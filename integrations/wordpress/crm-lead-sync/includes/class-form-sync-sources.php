<?php
/**
 * The form plugins that can be synced: how to list their forms and fields, and how to read a finished submission.
 * Shared with DBS Easy Form (its copy is generated from this file by that repo's sync-engine.py): keep it free of
 * anything specific to one of the two plugins.
 */

defined( 'ABSPATH' ) || exit;

class CRM_Lead_Sync_Sources {

	/** Field types that never hold an answer (or must never leave the site). */
	const SKIP_TYPES = '/captcha|recaptcha|turnstile|honeypot|password|credit|^card|html|divider|section|heading|^title$|^content$|^page|^break$|^hr$|step|submit|button|^captchar$|quiz|acceptance|^stripe|^paypal|^nonce|spam/i';

	/** id => name. */
	public static function all() {
		return array(
			'gravity'    => 'Gravity Forms',
			'cf7'        => 'Contact Form 7',
			'wpforms'    => 'WPForms',
			'elementor'  => 'Elementor Pro Forms',
			'ninja'      => 'Ninja Forms',
			'fluent'     => 'Fluent Forms',
			'formidable' => 'Formidable Forms',
			'forminator' => 'Forminator',
			'everest'    => 'Everest Forms',
			'sureforms'  => 'SureForms',
			'divi'       => 'Divi Contact Form',
		);
	}

	public static function active( $id ) {
		switch ( $id ) {
			case 'gravity':
				return class_exists( 'GFAPI' );
			case 'cf7':
				return class_exists( 'WPCF7_ContactForm' );
			case 'wpforms':
				return function_exists( 'wpforms' );
			case 'elementor':
				return defined( 'ELEMENTOR_PRO_VERSION' );
			case 'ninja':
				return function_exists( 'Ninja_Forms' );
			case 'fluent':
				return defined( 'FLUENTFORM' ) || defined( 'FLUENTFORM_VERSION' );
			case 'formidable':
				return class_exists( 'FrmEntry' );
			case 'forminator':
				return class_exists( 'Forminator_API' );
			case 'everest':
				return defined( 'EVF_VERSION' ) || class_exists( 'EverestForms' );
			case 'sureforms':
				return defined( 'SRFM_VER' );
			case 'divi':
				return function_exists( 'et_setup_theme' ) || defined( 'ET_BUILDER_VERSION' ) || defined( 'ET_BUILDER_PLUGIN_VERSION' );
		}
		return false;
	}

	/** Listen for finished submissions. Hooks of plugins that aren't installed simply never fire. */
	public static function listen() {
		$on = function ( $hook, $method, $args ) {
			add_action( $hook, function ( ...$a ) use ( $method ) {
				// A problem here must never break the visitor's form
				try {
					self::$method( ...$a );
				} catch ( \Throwable $e ) {
					error_log( 'CRM form sync (' . $method . '): ' . $e->getMessage() ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
				}
			}, 30, $args );
		};
		$on( 'gform_after_submission', 'on_gravity', 2 );
		$on( 'wpcf7_submit', 'on_cf7', 2 );
		$on( 'wpforms_process_complete', 'on_wpforms', 4 );
		$on( 'elementor_pro/forms/new_record', 'on_elementor', 1 );
		$on( 'ninja_forms_after_submission', 'on_ninja', 1 );
		$on( 'fluentform/submission_inserted', 'on_fluent', 3 );
		$on( 'fluentform_submission_inserted', 'on_fluent', 3 ); // before 5.0; the entry is only taken once
		$on( 'frm_after_create_entry', 'on_formidable', 3 );
		$on( 'frm_after_update_entry', 'on_formidable_update', 2 );
		$on( 'forminator_custom_form_submit_before_set_fields', 'on_forminator', 3 );
		$on( 'everest_forms_process_complete', 'on_everest', 4 );
		$on( 'srfm_form_submit', 'on_sureforms', 1 );
		$on( 'et_pb_contact_form_submit', 'on_divi', 3 );
	}

	// ── Submissions ──

	private static function on_gravity( $entry, $form ) {
		if ( isset( $entry['status'] ) && 'active' !== $entry['status'] ) {
			return; // spam or trash
		}
		$fields = array();
		foreach ( $form['fields'] as $f ) {
			$fields[ (string) $f->id ] = array( $f->adminLabel ? $f->adminLabel : $f->label, $f->get_value_export( $entry ), $f->type );
		}
		self::capture( 'gravity', $form['id'], $form['title'], $fields, $entry['id'], isset( $entry['source_url'] ) ? $entry['source_url'] : '' );
	}

	private static function on_cf7( $form, $result ) {
		// Mail can fail on a badly set up host: the lead is still real
		if ( empty( $result['status'] ) || ! in_array( $result['status'], array( 'mail_sent', 'mail_failed' ), true ) ) {
			return;
		}
		$sub = WPCF7_Submission::get_instance();
		if ( ! $sub ) {
			return;
		}
		$posted = (array) $sub->get_posted_data();
		$fields = array();
		foreach ( self::cf7_fields( $form ) as $key => $f ) {
			$fields[ $key ] = array( $f[0], isset( $posted[ $key ] ) ? $posted[ $key ] : '', $f[1] );
		}
		self::capture( 'cf7', $form->id(), $form->title(), $fields, '', (string) $sub->get_meta( 'url' ) );
	}

	private static function on_wpforms( $done, $entry, $form_data, $entry_id = 0 ) {
		if ( ! empty( $form_data['spam_reason'] ) ) {
			return;
		}
		$fields = array();
		foreach ( (array) $done as $id => $f ) {
			$fields[ (string) $id ] = array( isset( $f['name'] ) ? $f['name'] : '', isset( $f['value'] ) ? $f['value'] : '', isset( $f['type'] ) ? $f['type'] : '' );
		}
		$title = isset( $form_data['settings']['form_title'] ) ? $form_data['settings']['form_title'] : '';
		self::capture( 'wpforms', isset( $form_data['id'] ) ? $form_data['id'] : 0, $title, $fields, $entry_id );
	}

	private static function on_elementor( $record ) {
		$fields = array();
		foreach ( (array) $record->get( 'fields' ) as $id => $f ) {
			$fields[ (string) $id ] = array( ! empty( $f['title'] ) ? $f['title'] : $id, isset( $f['value'] ) ? $f['value'] : '', isset( $f['type'] ) ? $f['type'] : '' );
		}
		$name = (string) $record->get_form_settings( 'form_name' );
		$id   = (string) $record->get_form_settings( 'id' );
		self::capture( 'elementor', $id ? $id : sanitize_title( $name ), $name, $fields );
	}

	private static function on_ninja( $data ) {
		$fields = array();
		foreach ( ( isset( $data['fields'] ) ? (array) $data['fields'] : array() ) as $id => $f ) {
			$f   = (array) $f;
			$set = isset( $f['settings'] ) ? (array) $f['settings'] : array();
			$get = function ( $k ) use ( $f, $set ) {
				return isset( $f[ $k ] ) ? $f[ $k ] : ( isset( $set[ $k ] ) ? $set[ $k ] : '' );
			};
			$fields[ (string) ( isset( $f['id'] ) ? $f['id'] : $id ) ] = array( $get( 'label' ), $get( 'value' ), $get( 'type' ) );
		}
		$form = isset( $data['form_id'] ) ? $data['form_id'] : 0;
		$name = isset( $data['settings']['title'] ) ? $data['settings']['title'] : '';
		self::capture( 'ninja', $form, $name, $fields, isset( $data['actions']['save']['sub_id'] ) ? $data['actions']['save']['sub_id'] : '' );
	}

	private static function on_fluent( $entry_id, $data, $form ) {
		$fields = array();
		$known  = self::fluent_fields( isset( $form->form_fields ) ? $form->form_fields : '' );
		foreach ( (array) $data as $key => $v ) {
			if ( isset( $known[ $key ] ) ) {
				$fields[ $key ] = array( $known[ $key ][0], $v, $known[ $key ][1] );
			}
		}
		self::capture( 'fluent', $form->id, $form->title, $fields, $entry_id );
	}

	private static function on_formidable( $entry_id, $form_id, $args = array() ) {
		if ( ! empty( $args['is_child'] ) || ( defined( 'WP_IMPORTING' ) && WP_IMPORTING ) ) {
			return;
		}
		$entry = FrmEntry::getOne( $entry_id, true );
		if ( ! $entry ) {
			return;
		}
		if ( (int) $entry->is_draft ) {
			if ( 1 === (int) $entry->is_draft ) {
				set_transient( 'crm_lead_sync_frm_draft_' . (int) $entry_id, 1, 30 * DAY_IN_SECONDS ); // sent when it's finished
			}
			return; // unfinished, or spam
		}
		$fields = array();
		foreach ( FrmField::get_all_for_form( $form_id ) as $f ) {
			$v = isset( $entry->metas[ $f->id ] ) ? $entry->metas[ $f->id ] : '';
			if ( 'file' === $f->type ) {
				$v = array_filter( array_map( 'wp_get_attachment_url', array_map( 'absint', (array) $v ) ) );
			}
			$fields[ (string) $f->id ] = array( $f->name, $v, $f->type );
		}
		$form = FrmForm::getOne( $form_id );
		self::capture( 'formidable', $form_id, $form ? $form->name : '', $fields, $entry_id );
	}

	/** A saved draft that the visitor has now finished. */
	private static function on_formidable_update( $entry_id, $form_id ) {
		if ( get_transient( 'crm_lead_sync_frm_draft_' . (int) $entry_id ) ) {
			$entry = FrmEntry::getOne( $entry_id );
			if ( $entry && ! (int) $entry->is_draft ) {
				delete_transient( 'crm_lead_sync_frm_draft_' . (int) $entry_id );
				self::on_formidable( $entry_id, $form_id );
			}
		}
	}

	private static function on_forminator( $entry, $form_id, $data ) {
		if ( ! empty( $entry->is_spam ) || ! empty( $entry->draft_id ) ) {
			return;
		}
		$known  = self::fields( 'forminator', $form_id );
		$fields = array();
		foreach ( (array) $data as $item ) {
			$key = isset( $item['name'] ) ? (string) $item['name'] : '';
			if ( '' === $key || '_' === $key[0] ) {
				continue;
			}
			$fields[ $key ] = array( isset( $known[ $key ] ) ? $known[ $key ][0] : $key, isset( $item['value'] ) ? $item['value'] : '', isset( $known[ $key ] ) ? $known[ $key ][1] : preg_replace( '/-\d+$/', '', $key ) );
		}
		$forms = self::forms( 'forminator' );
		self::capture( 'forminator', $form_id, isset( $forms[ $form_id ] ) ? $forms[ $form_id ] : '', $fields, isset( $entry->entry_id ) ? $entry->entry_id : '' );
	}

	private static function on_everest( $done, $entry, $form_data, $entry_id = 0 ) {
		$fields = array();
		foreach ( (array) $done as $id => $f ) {
			$fields[ (string) $id ] = array( isset( $f['name'] ) ? $f['name'] : '', isset( $f['value'] ) ? $f['value'] : '', isset( $f['type'] ) ? $f['type'] : '' );
		}
		$title = isset( $form_data['settings']['form_title'] ) ? $form_data['settings']['form_title'] : '';
		self::capture( 'everest', isset( $form_data['id'] ) ? $form_data['id'] : 0, $title, $fields, $entry_id );
	}

	private static function on_sureforms( $res ) {
		$res = (array) $res;
		if ( empty( $res['form_id'] ) ) {
			return;
		}
		$known  = self::fields( 'sureforms', $res['form_id'] );
		$fields = array();
		foreach ( ( isset( $res['data'] ) ? (array) $res['data'] : array() ) as $key => $v ) {
			$fields[ (string) $key ] = array( isset( $known[ $key ] ) ? $known[ $key ][0] : self::humanise( $key ), $v, isset( $known[ $key ] ) ? $known[ $key ][1] : '' );
		}
		self::capture( 'sureforms', $res['form_id'], ! empty( $res['form_name'] ) ? $res['form_name'] : get_the_title( (int) $res['form_id'] ), $fields, isset( $res['entry_id'] ) ? $res['entry_id'] : '' );
	}

	private static function on_divi( $values, $error, $info = array() ) {
		if ( $error ) {
			return;
		}
		$info  = (array) $info;
		$id    = ! empty( $info['contact_form_unique_id'] ) ? $info['contact_form_unique_id'] : ( ! empty( $info['contact_form_id'] ) ? $info['contact_form_id'] : 'form' );
		$known = self::fields( 'divi', $id );
		$fields = array();
		foreach ( (array) $values as $key => $f ) {
			$f = (array) $f;
			$fields[ (string) $key ] = array( ! empty( $f['label'] ) ? $f['label'] : self::humanise( $key ), isset( $f['value'] ) ? $f['value'] : '', isset( $known[ $key ] ) ? $known[ $key ][1] : '' );
		}
		$forms = self::forms( 'divi' );
		self::capture( 'divi', $id, isset( $forms[ $id ] ) ? $forms[ $id ] : ( isset( $info['contact_form_id'] ) ? $info['contact_form_id'] : '' ), $fields );
	}

	/** Clean the answers and hand the submission to the engine. */
	private static function capture( $source, $form_id, $title, array $fields, $entry_id = '', $url = '' ) {
		$out   = array();
		$known = null;
		foreach ( $fields as $key => $f ) {
			if ( preg_match( self::SKIP_TYPES, (string) $f[2] ) ) {
				continue;
			}
			if ( '' === trim( (string) $f[0] ) ) {
				// Some plugins leave the question out for some field types: take it from the form itself
				$known = null === $known ? self::fields( $source, $form_id ) : $known;
				$f[0]  = isset( $known[ $key ] ) ? $known[ $key ][0] : '';
			}
			$out[ (string) $key ] = array( 'label' => self::label( $f[0], $key ), 'value' => self::text( $f[1] ), 'type' => sanitize_key( (string) $f[2] ) );
		}
		CRM_Lead_Sync_Engine::capture( $source, (string) $form_id, (string) $title, $out, $entry_id ? (string) $entry_id : '', (string) $url );
	}

	private static function label( $label, $key ) {
		$label = trim( sanitize_text_field( wp_strip_all_tags( (string) $label ) ) );
		return '' !== $label ? mb_substr( $label, 0, 200 ) : self::humanise( $key );
	}

	/** "your-name" → "Name", "phone_number" → "Phone number". */
	private static function humanise( $key ) {
		$k = trim( preg_replace( '/[-_\s]+/', ' ', (string) $key ) );
		$k = preg_replace( '/^your (?=\S)/i', '', $k );
		return ucfirst( sanitize_text_field( $k ) );
	}

	/** Any answer as text: lists are joined, uploads become their link, choice arrays their label. */
	private static function text( $v ) {
		if ( is_object( $v ) ) {
			$v = (array) $v;
		}
		if ( is_array( $v ) ) {
			foreach ( array( 'file_url', 'label' ) as $k ) {
				if ( ! empty( $v[ $k ] ) ) {
					return self::text( $v[ $k ] );
				}
			}
			unset( $v['type'], $v['name'], $v['file_path'] );
			$parts = array_filter( array_map( array( __CLASS__, 'text' ), $v ), 'strlen' );
			// Names and addresses read better without commas between first and last name
			return implode( array_intersect( array( 'first_name', 'first-name', 'first', 'last' ), array_map( 'strval', array_keys( $v ) ) ) ? ' ' : ', ', $parts );
		}
		return is_bool( $v ) ? ( $v ? 'Yes' : '' ) : trim( mb_substr( sanitize_textarea_field( html_entity_decode( (string) $v, ENT_QUOTES, 'UTF-8' ) ), 0, 5000 ) );
	}

	// ── Lists for the settings screens ──

	/** form id => title */
	public static function forms( $source ) {
		global $wpdb;
		$out = array();
		if ( ! self::active( $source ) ) {
			return $out;
		}
		switch ( $source ) {
			case 'gravity':
				foreach ( (array) GFAPI::get_forms() as $f ) {
					$out[ $f['id'] ] = $f['title'];
				}
				break;
			case 'cf7':
				$out = self::posts( 'wpcf7_contact_form' );
				break;
			case 'wpforms':
				$out = self::posts( 'wpforms' );
				break;
			case 'everest':
				$out = self::posts( 'everest_form' );
				break;
			case 'sureforms':
				$out = self::posts( 'sureforms_form' );
				break;
			case 'ninja':
				foreach ( (array) Ninja_Forms()->form()->get_forms() as $f ) {
					$out[ $f->get_id() ] = $f->get_setting( 'title' );
				}
				break;
			case 'fluent':
				foreach ( (array) $wpdb->get_results( "SELECT id, title FROM {$wpdb->prefix}fluentform_forms ORDER BY id DESC LIMIT 500" ) as $f ) { // phpcs:ignore
					$out[ $f->id ] = $f->title;
				}
				break;
			case 'formidable':
				foreach ( (array) FrmForm::get_published_forms() as $f ) {
					$out[ $f->id ] = $f->name;
				}
				break;
			case 'forminator':
				foreach ( (array) Forminator_API::get_forms( null, 1, 500 ) as $f ) {
					if ( is_object( $f ) ) {
						$out[ $f->id ] = ! empty( $f->settings['formName'] ) ? $f->settings['formName'] : $f->name;
					}
				}
				break;
			case 'elementor':
				foreach ( self::elementor_forms() as $id => $f ) {
					$out[ $id ] = $f['title'];
				}
				break;
			case 'divi':
				foreach ( self::divi_forms() as $id => $f ) {
					$out[ $id ] = $f['title'];
				}
				break;
		}
		return array_map( 'strval', $out );
	}

	/** field key => [label, type] */
	public static function fields( $source, $form_id ) {
		global $wpdb;
		$out = array();
		if ( ! self::active( $source ) ) {
			return $out;
		}
		switch ( $source ) {
			case 'gravity':
				$form = GFAPI::get_form( $form_id );
				foreach ( ( $form ? $form['fields'] : array() ) as $f ) {
					$out[ $f->id ] = array( $f->adminLabel ? $f->adminLabel : $f->label, $f->type );
				}
				break;
			case 'cf7':
				$form = WPCF7_ContactForm::get_instance( (int) $form_id );
				$out  = $form ? self::cf7_fields( $form ) : array();
				break;
			case 'wpforms':
			case 'everest':
				$post = get_post( (int) $form_id );
				$json = $post ? json_decode( $post->post_content, true ) : null;
				$list = is_array( $json ) ? ( isset( $json['form_fields'] ) ? $json['form_fields'] : ( isset( $json['fields'] ) ? $json['fields'] : array() ) ) : array();
				foreach ( (array) $list as $id => $f ) {
					$out[ $id ] = array( isset( $f['label'] ) ? wp_unslash( $f['label'] ) : '', isset( $f['type'] ) ? $f['type'] : '' );
				}
				break;
			case 'ninja':
				foreach ( (array) Ninja_Forms()->form( (int) $form_id )->get_fields() as $f ) {
					$out[ $f->get_id() ] = array( $f->get_setting( 'label' ), $f->get_setting( 'type' ) );
				}
				break;
			case 'fluent':
				$out = self::fluent_fields( $wpdb->get_var( $wpdb->prepare( "SELECT form_fields FROM {$wpdb->prefix}fluentform_forms WHERE id = %d", $form_id ) ) );
				break;
			case 'formidable':
				foreach ( (array) FrmField::get_all_for_form( (int) $form_id ) as $f ) {
					$out[ $f->id ] = array( $f->name, $f->type );
				}
				break;
			case 'forminator':
				foreach ( (array) Forminator_API::get_form_fields( (int) $form_id ) as $f ) {
					if ( is_object( $f ) && ! empty( $f->slug ) ) {
						$a = (array) $f->to_formatted_array();
						$out[ $f->slug ] = array( isset( $a['field_label'] ) ? $a['field_label'] : '', isset( $a['type'] ) ? $a['type'] : '' );
					}
				}
				break;
			case 'sureforms':
				$post = get_post( (int) $form_id );
				$out  = $post ? self::sureforms_fields( parse_blocks( $post->post_content ) ) : array();
				break;
			case 'elementor':
				$all = self::elementor_forms();
				$out = isset( $all[ $form_id ] ) ? $all[ $form_id ]['fields'] : array();
				break;
			case 'divi':
				$all = self::divi_forms();
				$out = isset( $all[ $form_id ] ) ? $all[ $form_id ]['fields'] : array();
				break;
		}
		$clean = array();
		foreach ( $out as $key => $f ) {
			if ( ! preg_match( self::SKIP_TYPES, (string) $f[1] ) ) {
				$clean[ (string) $key ] = array( self::label( $f[0], $key ), sanitize_key( (string) $f[1] ) );
			}
		}
		return $clean;
	}

	private static function posts( $type ) {
		$out = array();
		foreach ( get_posts( array( 'post_type' => $type, 'post_status' => 'publish', 'numberposts' => 500, 'orderby' => 'title', 'order' => 'ASC', 'suppress_filters' => true ) ) as $p ) {
			$out[ $p->ID ] = $p->post_title ? $p->post_title : '#' . $p->ID;
		}
		return $out;
	}

	private static function cf7_fields( $form ) {
		$out = array();
		foreach ( (array) $form->scan_form_tags() as $t ) {
			// Uploads are deleted by Contact Form 7 after the email goes out, so there is no link to send
			if ( '' !== (string) $t->name && 'file' !== $t->basetype ) {
				$out[ $t->name ] = array( self::humanise( $t->name ), $t->basetype );
			}
		}
		return $out;
	}

	private static function fluent_fields( $json ) {
		$j   = json_decode( (string) $json, true );
		$out = array();
		$add = function ( $list ) use ( &$add, &$out ) {
			foreach ( (array) $list as $f ) {
				if ( ! empty( $f['columns'] ) ) {
					foreach ( $f['columns'] as $c ) {
						$add( isset( $c['fields'] ) ? $c['fields'] : array() );
					}
				} elseif ( ! empty( $f['attributes']['name'] ) ) {
					$s    = isset( $f['settings'] ) ? $f['settings'] : array();
					$type = isset( $f['element'] ) ? $f['element'] : '';
					$out[ $f['attributes']['name'] ] = array( ! empty( $s['admin_field_label'] ) ? $s['admin_field_label'] : ( ! empty( $s['label'] ) ? $s['label'] : ( 'input_name' === $type ? 'Name' : '' ) ), $type );
				}
			}
		};
		$add( isset( $j['fields'] ) ? $j['fields'] : array() );
		return $out;
	}

	private static function sureforms_fields( $blocks ) {
		$out = array();
		foreach ( (array) $blocks as $b ) {
			if ( ! empty( $b['blockName'] ) && 0 === strpos( $b['blockName'], 'srfm/' ) && ! empty( $b['attrs']['slug'] ) ) {
				$out[ $b['attrs']['slug'] ] = array( isset( $b['attrs']['label'] ) ? $b['attrs']['label'] : '', substr( $b['blockName'], 5 ) );
			}
			$out += self::sureforms_fields( isset( $b['innerBlocks'] ) ? $b['innerBlocks'] : array() );
		}
		return $out;
	}

	/** Form widgets on published Elementor pages and templates. */
	private static function elementor_forms() {
		global $wpdb;
		static $out = null;
		if ( null !== $out ) {
			return $out;
		}
		$out  = array();
		$rows = $wpdb->get_results( "SELECT p.post_title, m.meta_value FROM {$wpdb->postmeta} m JOIN {$wpdb->posts} p ON p.ID = m.post_id WHERE m.meta_key = '_elementor_data' AND p.post_status = 'publish' AND p.post_type <> 'revision' AND m.meta_value LIKE '%\"widgetType\":\"form\"%' LIMIT 200" ); // phpcs:ignore
		$walk = function ( $els, $page ) use ( &$walk, &$out ) {
			foreach ( (array) $els as $e ) {
				if ( isset( $e['widgetType'], $e['id'] ) && 'form' === $e['widgetType'] ) {
					$s = isset( $e['settings'] ) ? $e['settings'] : array();
					$fields = array();
					foreach ( ( isset( $s['form_fields'] ) ? (array) $s['form_fields'] : array() ) as $f ) {
						$id = ! empty( $f['custom_id'] ) ? $f['custom_id'] : ( isset( $f['_id'] ) ? $f['_id'] : '' );
						if ( $id ) {
							$fields[ $id ] = array( isset( $f['field_label'] ) ? $f['field_label'] : '', isset( $f['field_type'] ) ? $f['field_type'] : 'text' );
						}
					}
					$out[ (string) $e['id'] ] = array( 'title' => ( ! empty( $s['form_name'] ) ? $s['form_name'] : 'Form' ) . ' (' . $page . ')', 'fields' => $fields );
				}
				$walk( isset( $e['elements'] ) ? $e['elements'] : array(), $page );
			}
		};
		foreach ( (array) $rows as $r ) {
			$walk( json_decode( $r->meta_value, true ), $r->post_title );
		}
		return $out;
	}

	/** Contact Form modules in published Divi 4 content. Forms made elsewhere show up after their first submission. */
	private static function divi_forms() {
		global $wpdb;
		static $out = null;
		if ( null !== $out ) {
			return $out;
		}
		$out  = array();
		$rows = $wpdb->get_results( "SELECT post_title, post_content FROM {$wpdb->posts} WHERE post_status = 'publish' AND post_type <> 'revision' AND post_content LIKE '%[et_pb_contact_form %' LIMIT 200" ); // phpcs:ignore
		foreach ( (array) $rows as $r ) {
			preg_match_all( '/\[et_pb_contact_form ([^\]]*)\](.*?)\[\/et_pb_contact_form\]/s', $r->post_content, $m, PREG_SET_ORDER );
			foreach ( $m as $form ) {
				$a = (array) shortcode_parse_atts( $form[1] );
				if ( empty( $a['_unique_id'] ) ) {
					continue;
				}
				$fields = array();
				preg_match_all( '/\[et_pb_contact_field ([^\]]*)\]/', $form[2], $ff );
				foreach ( $ff[1] as $raw ) {
					$x = (array) shortcode_parse_atts( $raw );
					if ( ! empty( $x['field_id'] ) ) {
						$fields[ strtolower( $x['field_id'] ) ] = array( isset( $x['field_title'] ) ? $x['field_title'] : '', isset( $x['field_type'] ) ? $x['field_type'] : 'input' );
					}
				}
				$out[ $a['_unique_id'] ] = array( 'title' => ( ! empty( $a['title'] ) ? $a['title'] : 'Contact form' ) . ' (' . $r->post_title . ')', 'fields' => $fields );
			}
		}
		return $out;
	}
}
