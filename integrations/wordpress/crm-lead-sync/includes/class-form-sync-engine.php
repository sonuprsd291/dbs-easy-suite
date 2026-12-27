<?php
/**
 * Sends submissions of other form plugins to the CRM: maps the answers, adds ad tracking, keeps every submission until
 * the CRM has it, and tries again when the CRM can't be reached.
 * Shared with DBS Easy Form (its copy is generated from this file by that repo's sync-engine.py). What differs between
 * the two plugins is in CRM_Lead_Sync_Host.
 */

defined( 'ABSPATH' ) || exit;

class CRM_Lead_Sync_Engine {

	const OPTION     = 'crm_lead_sync_forms'; // { "cf7:12": { on, map, others, stage, owner, tags, name, cond } }
	const SEEN       = 'crm_lead_sync_seen';  // forms known only from their submissions
	const ALL        = 'crm_lead_sync_all_forms';
	const DB_OPTION  = 'crm_lead_sync_db';
	const DB_VERSION = 1;
	const CRON       = 'crm_lead_sync_retry';
	const MAX_TRIES  = 8;

	const URL_PARAMS = array(
		'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_adgroup', 'utm_ad',
		'adgroup_id', 'ad_id', 'placement', 'network', 'device', 'matchtype',
		'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'msclkid',
	);

	/** Names with a special meaning to the CRM: a visitor's answer must never be sent under one of them. */
	const RESERVED = array( 'tags', 'lead_tags', 'stage', 'lead_stage', 'assign_to', 'owner', 'wa_template', 'custom', 'key', '_hp', 'honeypot', 'client_ip', 'user_agent', 'site', 'form_name', 'event_id', 'first_touch' );

	private static $queue = array();
	private static $taken = array();

	public static function init() {
		if ( (int) get_option( self::DB_OPTION ) < self::DB_VERSION ) {
			self::install();
		}
		CRM_Lead_Sync_Sources::listen();
		add_action( 'shutdown', array( __CLASS__, 'flush' ), 1 );
		add_filter( 'cron_schedules', array( __CLASS__, 'schedules' ) );
		add_action( self::CRON, array( __CLASS__, 'retry_due' ) );
		if ( ! wp_next_scheduled( self::CRON ) ) {
			wp_schedule_event( time() + 300, 'crm_lead_sync_15min', self::CRON );
		}
	}

	public static function schedules( $s ) {
		$s['crm_lead_sync_15min'] = array( 'interval' => 15 * MINUTE_IN_SECONDS, 'display' => 'Every 15 minutes' );
		return $s;
	}

	public static function unschedule() {
		wp_clear_scheduled_hook( self::CRON );
	}

	public static function table() {
		global $wpdb;
		return $wpdb->prefix . 'crm_lead_sync_log';
	}

	public static function install() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$t = self::table();
		dbDelta( "CREATE TABLE {$t} (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			created_at datetime NOT NULL,
			source varchar(20) NOT NULL,
			form_id varchar(100) NOT NULL,
			form_title varchar(200) NOT NULL DEFAULT '',
			entry_id varchar(100) NOT NULL DEFAULT '',
			status varchar(20) NOT NULL DEFAULT 'pending',
			payload longtext NOT NULL,
			crm_id varchar(64) NULL,
			error text NULL,
			attempts smallint(5) unsigned NOT NULL DEFAULT 0,
			next_try datetime NULL,
			PRIMARY KEY  (id),
			KEY form (source,form_id),
			KEY status (status)
		) {$wpdb->get_charset_collate()};" );
		update_option( self::DB_OPTION, self::DB_VERSION );
	}

	// ── Settings per form ──

	public static function defaults() {
		return array( 'on' => 0, 'map' => array(), 'others' => 1, 'stage' => '', 'owner' => '', 'tags' => '', 'name' => '', 'cond' => array( 'field' => '', 'op' => 'is', 'value' => '' ) );
	}

	/** This form's settings. A form nobody has set up yet follows "send every form". */
	public static function form( $source, $form_id ) {
		$all = (array) get_option( self::OPTION, array() );
		$key = $source . ':' . $form_id;
		$f   = isset( $all[ $key ] ) && is_array( $all[ $key ] ) ? $all[ $key ] : array( 'on' => get_option( self::ALL ) ? 1 : 0 );
		return array_merge( self::defaults(), $f );
	}

	public static function save_form( $source, $form_id, array $f ) {
		$all = (array) get_option( self::OPTION, array() );
		$all[ $source . ':' . $form_id ] = array_merge( self::form( $source, $form_id ), $f );
		update_option( self::OPTION, $all, false );
	}

	/** What the answers can be sent as. */
	public static function targets() {
		return array(
			'name'       => __( 'Full name', 'crm-lead-sync' ),
			'first_name' => __( 'First name', 'crm-lead-sync' ),
			'last_name'  => __( 'Last name', 'crm-lead-sync' ),
			'email'      => __( 'Email', 'crm-lead-sync' ),
			'phone'      => __( 'Phone', 'crm-lead-sync' ),
			'company'    => __( 'Company', 'crm-lead-sync' ),
			'message'    => __( 'Message / notes', 'crm-lead-sync' ),
			'value'      => __( 'Deal value', 'crm-lead-sync' ),
			'city'       => __( 'City', 'crm-lead-sync' ),
			'state'      => __( 'State', 'crm-lead-sync' ),
			'zip'        => __( 'PIN / ZIP code', 'crm-lead-sync' ),
			'country'    => __( 'Country', 'crm-lead-sync' ),
		);
	}

	/** Hidden fields that already hold tracking can be used instead of what's captured automatically. */
	public static function tracking_targets() {
		return array(
			'utm_source' => 'UTM source', 'utm_medium' => 'UTM medium', 'utm_campaign' => 'UTM campaign', 'utm_term' => 'UTM term / keyword', 'utm_content' => 'UTM content',
			'utm_id' => 'Campaign ID', 'utm_adgroup' => 'Ad group / ad set', 'utm_ad' => 'Ad', 'gclid' => 'gclid', 'gbraid' => 'gbraid', 'wbraid' => 'wbraid',
			'fbclid' => 'fbclid', 'fbc' => 'fbc', 'fbp' => 'fbp', 'event_id' => 'Pixel event ID',
		);
	}

	/** The CRM field an answer belongs to, from its type and label; '' when it should go under its own label. */
	public static function guess( $label, $type ) {
		$l     = strtolower( trim( preg_replace( '/[^a-z0-9]+/i', ' ', $label ) ) );
		$rules = array(
			'email'      => '/\be ?mail\b/',
			'phone'      => '/\b(phone|mobile|whats ?app|telephone|contact (no|number))\b|^tel$/',
			'first_name' => '/\b(first|given) name\b/',
			'last_name'  => '/\b(last|family) name\b|\bsurname\b/',
			'company'    => '/\b(company|business|organi[sz]ation|firm)( name)?$/',
			'name'       => '/^((your|full|contact|customer|client) )*name$/',
			'city'       => '/^(your )?(city|town)( name)?$/',
			'state'      => '/^(your )?state$/',
			'zip'        => '/^(your )?(pin|zip|postal|post)( ?code)?$|^pincode$/',
			'country'    => '/^(your )?country$/',
			'message'    => '/^(your )?(message|comments?|enquiry|inquiry|requirements?|how can we help( you)?|comment or message)$/',
		);
		foreach ( $rules as $to => $re ) {
			if ( preg_match( $re, $l ) ) {
				return $to;
			}
		}
		$types = array( '/^(input_)?e-?mail$/' => 'email', '/^(phone|tel|phone_number|phone-number|input_phone)$/' => 'phone', '/^first-?name$/' => 'first_name', '/^last-?name$/' => 'last_name', '/^(input_)?names?$/' => 'name', '/^textarea$/' => 'message' );
		foreach ( $types as $re => $to ) {
			if ( preg_match( $re, (string) $type ) ) {
				return $to;
			}
		}
		return '';
	}

	/** The fields of a form as its plugin lists them, or as last submitted. */
	public static function fields( $source, $form_id ) {
		$f = CRM_Lead_Sync_Sources::fields( $source, $form_id );
		if ( ! $f ) {
			$seen = (array) get_option( self::SEEN, array() );
			$f    = isset( $seen[ $source . ':' . $form_id ]['fields'] ) ? $seen[ $source . ':' . $form_id ]['fields'] : array();
		}
		return $f;
	}

	/** Forms of a plugin, plus those only known from their submissions. */
	public static function forms( $source ) {
		$out = CRM_Lead_Sync_Sources::forms( $source );
		foreach ( (array) get_option( self::SEEN, array() ) as $key => $s ) {
			list( $src, $id ) = explode( ':', $key, 2 );
			if ( $src === $source && ! isset( $out[ $id ] ) ) {
				$out[ $id ] = $s['title'];
			}
		}
		return $out;
	}

	/** Remember a form that its plugin doesn't list (made in a popup, a global module…) so it can be set up. */
	private static function remember( $source, $form_id, $title, array $fields ) {
		if ( ! in_array( $source, array( 'elementor', 'divi', 'sureforms' ), true ) || array_key_exists( $form_id, CRM_Lead_Sync_Sources::forms( $source ) ) ) {
			return;
		}
		$list = array();
		foreach ( $fields as $k => $f ) {
			$list[ $k ] = array( $f['label'], $f['type'] );
		}
		$seen = (array) get_option( self::SEEN, array() );
		$key  = $source . ':' . $form_id;
		$new  = array( 'title' => $title ? $title : __( 'Form', 'crm-lead-sync' ) . ' ' . $form_id, 'fields' => $list );
		if ( ( isset( $seen[ $key ] ) ? $seen[ $key ] : null ) !== $new && ( isset( $seen[ $key ] ) || count( $seen ) < 200 ) ) {
			$seen[ $key ] = $new;
			update_option( self::SEEN, $seen, false );
		}
	}

	// ── A submission arrives (during the visitor's request) ──

	/**
	 * @param array $fields field key => [ label, value, type ]
	 */
	public static function capture( $source, $form_id, $title, array $fields, $entry_id, $url ) {
		global $wpdb;
		if ( '' === $form_id || CRM_Lead_Sync_Host::handled_elsewhere( $source, $form_id ) ) {
			return;
		}
		self::remember( $source, $form_id, $title, $fields );
		$f = self::form( $source, $form_id );
		if ( ! $f['on'] || ! CRM_Lead_Sync_Host::configured() || ! self::condition_met( $f['cond'], $fields ) ) {
			return;
		}
		$once = $source . ':' . $form_id . ':' . ( '' !== $entry_id ? $entry_id : md5( wp_json_encode( $fields ) ) );
		if ( isset( self::$taken[ $once ] ) ) {
			return; // the plugin announced the same submission twice
		}
		self::$taken[ $once ] = true;
		if ( '' !== $entry_id && $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . self::table() . ' WHERE source = %s AND form_id = %s AND entry_id = %s LIMIT 1', $source, $form_id, $entry_id ) ) ) { // phpcs:ignore
			return;
		}

		$payload = self::payload( $f, $fields, self::tracking( array( $url ) ) );
		$page    = self::page_url( $url );
		if ( $page && empty( $payload['landing_page'] ) ) {
			$payload['landing_page'] = $page;
		}
		$payload['page_url']   = $page;
		$payload['form_name']  = '' !== $f['name'] ? $f['name'] : ( '' !== $title ? $title : CRM_Lead_Sync_Sources::all()[ $source ] );
		$payload['client_ip']  = CRM_Lead_Sync_Host::ip();
		$payload['user_agent'] = isset( $_SERVER['HTTP_USER_AGENT'] ) ? mb_substr( sanitize_text_field( wp_unslash( $_SERVER['HTTP_USER_AGENT'] ) ), 0, 400 ) : '';
		$payload['site']       = home_url();
		foreach ( array( 'stage' => 'stage', 'owner' => 'assign_to', 'tags' => 'tags' ) as $from => $to ) {
			if ( '' !== $f[ $from ] ) {
				$payload[ $to ] = $f[ $from ];
			}
		}

		$wpdb->insert( self::table(), array(
			'created_at' => current_time( 'mysql', true ),
			'source'     => $source,
			'form_id'    => mb_substr( $form_id, 0, 100 ),
			'form_title' => mb_substr( $payload['form_name'], 0, 200 ),
			'entry_id'   => mb_substr( $entry_id, 0, 100 ),
			'payload'    => '{}',
			'next_try'   => gmdate( 'Y-m-d H:i:s', time() + 5 * MINUTE_IN_SECONDS ), // if this request dies before sending
		) );
		$id = (int) $wpdb->insert_id;
		if ( empty( $payload['event_id'] ) ) {
			$payload['event_id'] = $source . '_' . ( '' !== $entry_id ? $entry_id : 's' . $id );
		}
		/**
		 * Change what is sent to the CRM. Return an empty value to not send this submission.
		 *
		 * @param array  $payload Field name => value.
		 * @param string $source  Form plugin id, e.g. "cf7".
		 * @param string $form_id
		 * @param array  $fields  field key => [ label, value, type ]
		 */
		$payload = apply_filters( 'crm_lead_sync_form_payload', $payload, $source, $form_id, $fields );
		if ( ! $id ) {
			// The log table is missing or full: still deliver, straight away
			if ( $payload ) {
				CRM_Lead_Sync_Host::send( $payload );
			}
			return;
		}
		if ( ! $payload ) {
			$wpdb->delete( self::table(), array( 'id' => $id ) );
			return;
		}
		$wpdb->update( self::table(), array( 'payload' => wp_json_encode( $payload, JSON_INVALID_UTF8_SUBSTITUTE ) ), array( 'id' => $id ) );
		self::$queue[] = $id;
	}

	private static function condition_met( $c, array $fields ) {
		if ( empty( $c['field'] ) ) {
			return true;
		}
		$have = strtolower( isset( $fields[ $c['field'] ] ) ? $fields[ $c['field'] ]['value'] : '' );
		$want = strtolower( trim( (string) $c['value'] ) );
		switch ( $c['op'] ) {
			case 'not':
				return $have !== $want;
			case 'contains':
				return '' !== $want && false !== strpos( $have, $want );
			case 'filled':
				return '' !== $have;
		}
		return $have === $want;
	}

	/** Answers and tracking → what the CRM gets. Fields mapped by hand win over guesses, guesses over tracking. */
	public static function payload( array $f, array $fields, array $tracking = array() ) {
		$out    = array();
		$custom = array();
		$rest   = array();
		foreach ( $fields as $key => $x ) {
			$to = isset( $f['map'][ $key ] ) ? (string) $f['map'][ $key ] : '';
			if ( '' === $x['value'] || 'none' === $to ) {
				continue;
			}
			if ( 0 === strpos( $to, 'custom:' ) ) {
				$k            = substr( $to, 7 );
				$custom[ $k ] = isset( $custom[ $k ] ) ? $custom[ $k ] . ', ' . $x['value'] : $x['value'];
			} elseif ( '' !== $to && 'label' !== $to ) {
				$out[ $to ] = isset( $out[ $to ] ) ? $out[ $to ] . ( 'message' === $to ? "\n" . $x['label'] . ': ' : ' ' ) . $x['value'] : $x['value'];
			} else {
				$rest[ $key ] = $x + array( 'guess' => '' === $to );
			}
		}
		foreach ( $rest as $key => $x ) {
			$to = $x['guess'] ? self::guess( $x['label'], $x['type'] ) : '';
			if ( '' !== $to && ! isset( $out[ $to ] ) ) {
				$out[ $to ] = $x['value'];
				unset( $rest[ $key ] );
			}
		}
		if ( $f['others'] ) {
			foreach ( $rest as $x ) {
				$k = $x['label'];
				if ( in_array( str_replace( array( ' ', '-' ), '_', strtolower( $k ) ), self::RESERVED, true ) ) {
					$k = 'Form ' . $k;
				}
				for ( $base = $k, $i = 2; isset( $out[ $k ] ); $i++ ) {
					$k = $base . ' ' . $i;
				}
				$out[ $k ] = $x['value'];
			}
		} else {
			foreach ( $rest as $x ) {
				if ( ! $x['guess'] ) {
					$out[ $x['label'] ] = $x['value']; // "By its label" was chosen for this one
				}
			}
		}
		if ( $custom ) {
			$out['custom'] = $custom;
		}
		return $out + $tracking;
	}

	/** The page the form was on: given by the form plugin, else the browser's referrer (forms are sent by AJAX). */
	private static function page_url( $url ) {
		if ( $url && false === strpos( $url, 'admin-ajax.php' ) && false === strpos( $url, '/wp-json/' ) ) {
			return esc_url_raw( $url );
		}
		return esc_url_raw( isset( $_SERVER['HTTP_REFERER'] ) ? wp_unslash( $_SERVER['HTTP_REFERER'] ) : '' );
	}

	/** Ad and visit details from the cookies of crm-track.js, Meta Pixel and Google Analytics, or from the page address. */
	public static function tracking( array $urls = array() ) {
		$data   = array();
		$cookie = function ( $name ) {
			return isset( $_COOKIE[ $name ] ) && is_string( $_COOKIE[ $name ] ) ? sanitize_text_field( wp_unslash( $_COOKIE[ $name ] ) ) : '';
		};

		// Last touch from crm-track.js. The visitor can edit cookies, so only tracking names are taken from it.
		$last = json_decode( isset( $_COOKIE['_crm_lt'] ) && is_string( $_COOKIE['_crm_lt'] ) ? wp_unslash( $_COOKIE['_crm_lt'] ) : '', true );
		if ( is_array( $last ) ) {
			foreach ( $last as $k => $v ) {
				$k = sanitize_key( $k );
				if ( 'ts' !== $k && is_scalar( $v ) && '' !== $v && ! in_array( $k, self::RESERVED, true ) ) {
					$data[ $k ] = mb_substr( sanitize_text_field( (string) $v ), 0, 2000 );
				}
			}
		}

		$urls[] = isset( $_SERVER['HTTP_REFERER'] ) ? wp_unslash( $_SERVER['HTTP_REFERER'] ) : '';
		foreach ( $urls as $url ) {
			$query = wp_parse_url( (string) $url, PHP_URL_QUERY );
			if ( ! $query ) {
				continue;
			}
			parse_str( $query, $params );
			foreach ( self::URL_PARAMS as $p ) {
				if ( empty( $data[ $p ] ) && ! empty( $params[ $p ] ) && is_string( $params[ $p ] ) ) {
					$data[ $p ] = mb_substr( sanitize_text_field( $params[ $p ] ), 0, 2000 );
				}
			}
		}

		$first = isset( $_COOKIE['_crm_ft'] ) && is_string( $_COOKIE['_crm_ft'] ) ? wp_unslash( $_COOKIE['_crm_ft'] ) : '';
		if ( $first && strlen( $first ) < 8000 && is_array( json_decode( $first, true ) ) ) {
			$data['first_touch'] = $first;
		}
		if ( $cookie( '_fbc' ) ) {
			$data['fbc'] = $cookie( '_fbc' );
		} elseif ( ! empty( $data['fbclid'] ) ) {
			$data['fbc'] = 'fb.1.' . round( microtime( true ) * 1000 ) . '.' . $data['fbclid'];
		}
		if ( $cookie( '_fbp' ) ) {
			$data['fbp'] = $cookie( '_fbp' );
		}

		// Google Analytics client ID, and the session ID when only one GA property is on the site
		if ( preg_match( '/(\d+\.\d+)$/', $cookie( '_ga' ), $m ) ) {
			$data['ga_client_id'] = $m[1];
		}
		$ga_sessions = preg_grep( '/^_ga_[A-Z0-9]+$/', array_map( 'strval', array_keys( $_COOKIE ) ) );
		if ( 1 === count( $ga_sessions ) && preg_match( '/^GS\d+\.\d+\.s?(\d+)/', $cookie( reset( $ga_sessions ) ), $m ) ) {
			$data['ga_session_id'] = $m[1];
		}
		return $data;
	}

	// ── Sending ──

	/** After the page has been sent to the visitor, so the form never waits for the CRM. */
	public static function flush() {
		if ( ! self::$queue ) {
			return;
		}
		ignore_user_abort( true );
		if ( function_exists( 'fastcgi_finish_request' ) ) {
			fastcgi_finish_request();
		} elseif ( function_exists( 'litespeed_finish_request' ) ) {
			litespeed_finish_request();
		}
		$ids         = self::$queue;
		self::$queue = array();
		foreach ( $ids as $id ) {
			self::send( $id );
		}
	}

	/** Send one submission; records the result and when to try again. */
	public static function send( $id ) {
		global $wpdb;
		$t   = self::table();
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$t} WHERE id = %d", $id ), ARRAY_A ); // phpcs:ignore
		if ( ! $row || 'pending' !== $row['status'] ) {
			return $row && 'sent' === $row['status'];
		}
		$tries = (int) $row['attempts'] + 1;
		// Take it first: two requests at the same moment must not send the same lead twice
		$mine = $wpdb->query( $wpdb->prepare( "UPDATE {$t} SET attempts = %d, next_try = %s WHERE id = %d AND status = 'pending' AND attempts = %d", $tries, gmdate( 'Y-m-d H:i:s', time() + 15 * MINUTE_IN_SECONDS ), $id, $tries - 1 ) ); // phpcs:ignore
		if ( ! $mine ) {
			return false;
		}
		$payload = json_decode( $row['payload'], true );
		$res     = is_array( $payload ) && $payload ? CRM_Lead_Sync_Host::send( $payload ) : new WP_Error( 'empty', __( 'Nothing to send', 'crm-lead-sync' ), array( 'status' => 400 ) );
		if ( is_wp_error( $res ) ) {
			$data  = $res->get_error_data();
			$code  = is_array( $data ) && isset( $data['status'] ) ? (int) $data['status'] : 0;
			$final = 400 === $code || $tries >= self::MAX_TRIES; // bad data won't get better by trying again
			$wpdb->update( $t, array(
				'status'   => $final ? 'failed' : 'pending',
				'error'    => mb_substr( $res->get_error_message(), 0, 500 ),
				'next_try' => $final ? null : gmdate( 'Y-m-d H:i:s', time() + min( 6 * HOUR_IN_SECONDS, 15 * MINUTE_IN_SECONDS * pow( 2, $tries - 1 ) ) ),
			), array( 'id' => $id ) );
			return false;
		}
		$wpdb->update( $t, array( 'status' => 'sent', 'crm_id' => mb_substr( (string) $res, 0, 64 ), 'error' => null, 'next_try' => null ), array( 'id' => $id ) );
		return true;
	}

	/** "Send again": also for one that was given up on, or already sent. */
	public static function resend( $id ) {
		global $wpdb;
		$wpdb->update( self::table(), array( 'status' => 'pending', 'attempts' => 0, 'error' => null ), array( 'id' => (int) $id ) );
		return self::send( (int) $id );
	}

	public static function retry_due() {
		global $wpdb;
		$t = self::table();
		// Submissions hold personal details: delivered ones are kept 30 days, others 90
		$days = (int) apply_filters( 'crm_lead_sync_keep_days', 30 );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$t} WHERE ( status = 'sent' AND created_at < %s ) OR created_at < %s", gmdate( 'Y-m-d H:i:s', time() - $days * DAY_IN_SECONDS ), gmdate( 'Y-m-d H:i:s', time() - max( 90, $days ) * DAY_IN_SECONDS ) ) ); // phpcs:ignore
		if ( ! CRM_Lead_Sync_Host::configured() ) {
			return;
		}
		$ids = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM {$t} WHERE status = 'pending' AND ( next_try IS NULL OR next_try <= %s ) ORDER BY id LIMIT 20", current_time( 'mysql', true ) ) ); // phpcs:ignore
		foreach ( $ids as $id ) {
			self::send( (int) $id );
		}
	}

	/** "cf7:12" => [ sent, pending, failed ] */
	public static function counts() {
		global $wpdb;
		$out = array();
		foreach ( (array) $wpdb->get_results( 'SELECT source, form_id, status, COUNT(*) AS n FROM ' . self::table() . ' GROUP BY source, form_id, status' ) as $r ) { // phpcs:ignore
			$out[ $r->source . ':' . $r->form_id ][ $r->status ] = (int) $r->n;
		}
		return $out;
	}

	public static function uninstall() {
		global $wpdb;
		$wpdb->query( 'DROP TABLE IF EXISTS ' . self::table() ); // phpcs:ignore
		foreach ( array( self::OPTION, self::SEEN, self::ALL, self::DB_OPTION ) as $o ) {
			delete_option( $o );
		}
		self::unschedule();
	}
}
