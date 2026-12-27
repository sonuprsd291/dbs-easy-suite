<?php
/**
 * Gravity Forms feed add-on: maps form fields to CRM lead fields and posts
 * each entry to the CRM's /api/leads/inbound endpoint with full ad tracking.
 */

defined( 'ABSPATH' ) || exit;

class CRM_Lead_Sync_AddOn extends GFFeedAddOn {

	protected $_version                  = CRM_LEAD_SYNC_VERSION;
	protected $_min_gravityforms_version = '2.5';
	protected $_slug                     = 'crm-lead-sync';
	protected $_path                     = 'crm-lead-sync/crm-lead-sync.php';
	protected $_full_path                = CRM_LEAD_SYNC_FILE;
	protected $_title                    = 'CRM Lead Sync for Gravity Forms';
	protected $_short_title              = 'CRM Lead Sync';

	protected $_capabilities_settings_page = 'gravityforms_edit_settings';
	protected $_capabilities_form_settings = 'gravityforms_edit_forms';
	protected $_capabilities_uninstall     = 'gravityforms_uninstall';

	/** Cookies written by crm-track.js and the Meta Pixel. */
	const TRACKING_COOKIES = array( '_crm_lt', '_crm_ft', '_fbc', '_fbp' );

	/** Query params read from the page URL when the tracking script isn't installed. */
	const URL_PARAMS = array(
		'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id', 'utm_adgroup', 'utm_ad',
		'adgroup_id', 'ad_id', 'placement', 'network', 'device', 'matchtype',
		'gclid', 'gbraid', 'wbraid', 'fbclid', 'ttclid', 'msclkid',
	);

	private static $_instance = null;

	public static function get_instance() {
		if ( null === self::$_instance ) {
			self::$_instance = new self();
		}
		return self::$_instance;
	}

	// ─────────────────────────────────────────────────────────────────────────
	// Setup
	// ─────────────────────────────────────────────────────────────────────────

	public function init() {
		parent::init();

		// Send in a background request instead of during the visitor's submission
		$this->_async_feed_processing = (bool) $this->get_plugin_setting( 'send_in_background' );

		// Capture tracking while the visitor's cookies are still available
		add_action( 'gform_entry_created', array( $this, 'capture_tracking' ), 10, 2 );

		if ( $this->get_plugin_setting( 'load_tracking_script' ) ) {
			add_action( 'wp_enqueue_scripts', array( $this, 'enqueue_tracking_script' ), 1 );
		}
	}

	public function init_admin() {
		parent::init_admin();
		add_filter( 'gform_entry_detail_meta_boxes', array( $this, 'register_meta_box' ), 10, 3 );
		add_action( 'admin_post_crm_lead_sync_resend', array( $this, 'handle_resend' ) );
		add_action( 'admin_post_crm_lead_sync_sync_fields', array( $this, 'handle_sync_fields' ) );
	}

	public function get_menu_icon() {
		return 'dashicons-groups';
	}

	public function enqueue_tracking_script() {
		$url = $this->crm_url();
		if ( ! $url ) {
			return;
		}
		wp_enqueue_script( 'crm-track', $url . '/crm-track.js', array(), null, array( 'strategy' => 'async', 'in_footer' => false ) );
	}

	// ─────────────────────────────────────────────────────────────────────────
	// Global settings (Forms → Settings → CRM Lead Sync)
	// ─────────────────────────────────────────────────────────────────────────

	public function plugin_settings_fields() {
		return array(
			array(
				'title'       => esc_html__( 'CRM connection', 'crm-lead-sync' ),
				'description' => esc_html__( 'Find these in your CRM under Settings → Website lead tracking.', 'crm-lead-sync' ),
				'fields'      => array(
					array(
						'name'              => 'crm_url',
						'label'             => esc_html__( 'CRM URL', 'crm-lead-sync' ),
						'type'              => 'text',
						'class'             => 'medium',
						'placeholder'       => 'https://crm.yourdomain.com',
						'required'          => true,
						'feedback_callback' => array( $this, 'is_valid_url' ),
					),
					array(
						'name'              => 'api_key',
						'label'             => esc_html__( 'API key', 'crm-lead-sync' ),
						'type'              => 'text',
						'input_type'        => 'password',
						'class'             => 'medium',
						'placeholder'       => 'crm_…',
						'required'          => true,
						'feedback_callback' => array( $this, 'is_valid_key_format' ),
					),
					array(
						'name' => 'connection_status',
						'type' => 'html',
						// Only call the CRM while the settings page is actually open
						'html' => $this->is_plugin_settings( $this->_slug ) ? $this->connection_status_html() . ( $this->crm_url() && $this->api_key() ? $this->sync_button_html() : '' ) : '',
					),
				),
			),
			array(
				'title'  => esc_html__( 'Tracking', 'crm-lead-sync' ),
				'fields' => array(
					array(
						'name'    => 'tracking_options',
						'label'   => esc_html__( 'Website tracking', 'crm-lead-sync' ),
						'type'    => 'checkbox',
						'choices' => array(
							array(
								'name'          => 'load_tracking_script',
								'label'         => esc_html__( 'Load the CRM tracking script on every page (recommended)', 'crm-lead-sync' ),
								'default_value' => 1,
								'tooltip'       => esc_html__( 'Remembers UTM parameters, ad group, ad, gclid / gbraid / wbraid / fbclid and sets Meta _fbc / _fbp cookies for 90 days, so leads are attributed even when visitors browse a few pages before submitting. Leave this off only if you already add crm-track.js another way.', 'crm-lead-sync' ),
							),
						),
					),
					array(
						'name'    => 'delivery_options',
						'label'   => esc_html__( 'Delivery', 'crm-lead-sync' ),
						'type'    => 'checkbox',
						'choices' => array(
							array(
								'name'    => 'send_in_background',
								'label'   => esc_html__( 'Send to the CRM in the background', 'crm-lead-sync' ),
								'tooltip' => esc_html__( 'Makes form submission faster. Turn off if your host blocks background (loopback) requests and leads stop arriving.', 'crm-lead-sync' ),
							),
						),
					),
					array(
						'name' => 'pixel_help',
						'type' => 'html',
						'html' => '<p style="max-width:640px">' . wp_kses_post( __( '<strong>Meta Pixel dedupe:</strong> if your confirmation fires a browser Lead event, use the entry ID as the event ID so Meta counts it once:<br><code>&lt;script&gt;fbq(\'track\', \'Lead\', {}, {eventID: \'gf_{entry_id}\'});&lt;/script&gt;</code>', 'crm-lead-sync' ) ) . '</p>',
					),
				),
			),
		);
	}

	public function is_valid_url( $value ) {
		return (bool) wp_http_validate_url( $value );
	}

	public function is_valid_key_format( $value ) {
		return is_string( $value ) && strlen( trim( $value ) ) >= 20;
	}

	public function connection_status_html() {
		if ( ! $this->crm_url() || ! $this->api_key() ) {
			return '<p>' . esc_html__( 'Enter the CRM URL and API key, then click Save Settings.', 'crm-lead-sync' ) . '</p>';
		}
		$check = $this->check_connection( true );
		if ( true === $check['ok'] ) {
			return '<p style="color:#008a20"><span class="dashicons dashicons-yes-alt"></span> ' .
				sprintf( esc_html__( 'Connected to %s', 'crm-lead-sync' ), '<strong>' . esc_html( $check['brand'] ) . '</strong>' ) . '</p>';
		}
		return '<p style="color:#d63638"><span class="dashicons dashicons-warning"></span> ' . esc_html( $check['error'] ) . '</p>';
	}

	/** @return array{ok:bool,brand?:string,error?:string} */
	public function check_connection( $use_cache = false ) {
		$cache_key = $this->connection_cache_key();
		if ( $use_cache ) {
			$cached = get_transient( $cache_key );
			// Ignore results cached by older versions that didn't include custom fields
			if ( is_array( $cached ) && ( ! $cached['ok'] || array_key_exists( 'custom_fields', $cached ) ) ) {
				return $cached;
			}
		}
		$res = wp_remote_get(
			$this->crm_url() . '/api/leads/inbound',
			array( 'timeout' => 10, 'headers' => array( 'X-CRM-Key' => $this->api_key() ) )
		);
		if ( is_wp_error( $res ) ) {
			$out = array( 'ok' => false, 'error' => sprintf( __( 'Could not reach the CRM: %s', 'crm-lead-sync' ), $res->get_error_message() ) );
		} else {
			$code = wp_remote_retrieve_response_code( $res );
			$body = json_decode( wp_remote_retrieve_body( $res ), true );
			if ( 200 === $code && ! empty( $body['ok'] ) ) {
				$out = array(
					'ok'            => true,
					'brand'         => isset( $body['brand'] ) ? (string) $body['brand'] : 'CRM',
					'custom_fields' => isset( $body['customFields'] ) && is_array( $body['customFields'] ) ? $body['customFields'] : array(),
				);
			} elseif ( 401 === $code ) {
				$out = array( 'ok' => false, 'error' => __( 'The CRM rejected the API key. Copy it again from the CRM settings.', 'crm-lead-sync' ) );
			} else {
				$out = array( 'ok' => false, 'error' => sprintf( __( 'Unexpected response from the CRM (HTTP %d). Check the CRM URL.', 'crm-lead-sync' ), $code ) );
			}
		}
		set_transient( $cache_key, $out, $out['ok'] ? HOUR_IN_SECONDS : MINUTE_IN_SECONDS );
		if ( $out['ok'] ) {
			update_option( 'crm_lead_sync_last_sync', array( 'time' => time(), 'count' => count( $out['custom_fields'] ) ), false );
		}
		return $out;
	}

	private function connection_cache_key() {
		return 'crm_lead_sync_conn_v2_' . md5( $this->crm_url() . '|' . $this->api_key() );
	}

	/** "Sync fields from CRM" button: clears the cache and fetches the field list again. */
	public function sync_button_html() {
		$url  = wp_nonce_url( admin_url( 'admin-post.php?action=crm_lead_sync_sync_fields' ), 'crm_lead_sync_sync_fields' );
		$last = get_option( 'crm_lead_sync_last_sync' );
		$info = '';
		if ( is_array( $last ) && ! empty( $last['time'] ) ) {
			$info = sprintf(
				/* translators: 1: number of fields, 2: time ago */
				esc_html__( '%1$d custom field(s) · last synced %2$s ago', 'crm-lead-sync' ),
				(int) $last['count'],
				human_time_diff( (int) $last['time'] )
			);
		}
		$synced = isset( $_GET['crm_synced'] ) ? '<span style="color:#008a20;margin-left:8px">' . esc_html__( '✓ Synced', 'crm-lead-sync' ) . '</span>' : '';
		return '<p><a class="button" href="' . esc_url( $url ) . '"><span class="dashicons dashicons-update" style="vertical-align:text-bottom"></span> ' .
			esc_html__( 'Sync fields from CRM', 'crm-lead-sync' ) . '</a>' . $synced .
			( $info ? ' <span style="color:#646970;margin-left:8px">' . $info . '</span>' : '' ) . '</p>';
	}

	public function handle_sync_fields() {
		check_admin_referer( 'crm_lead_sync_sync_fields' );
		if ( ! GFCommon::current_user_can_any( array( $this->_capabilities_settings_page, $this->_capabilities_form_settings ) ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'crm-lead-sync' ) );
		}
		delete_transient( $this->connection_cache_key() );
		$this->check_connection( false );
		$back = wp_get_referer() ? wp_get_referer() : admin_url( 'admin.php?page=gf_settings&subview=' . $this->_slug );
		wp_safe_redirect( add_query_arg( 'crm_synced', '1', remove_query_arg( 'crm_synced', $back ) ) );
		exit;
	}

	/** Custom fields defined in the CRM (Settings → Custom lead fields). Cached for a minute. */
	public function get_crm_custom_fields() {
		if ( ! $this->crm_url() || ! $this->api_key() ) {
			return null;
		}
		$check = $this->check_connection( true );
		return $check['ok'] ? (array) $check['custom_fields'] : null;
	}

	private function crm_url() {
		return untrailingslashit( trim( (string) $this->setting_or_posted( 'crm_url' ) ) );
	}

	private function api_key() {
		return trim( (string) $this->setting_or_posted( 'api_key' ) );
	}

	/**
	 * While the settings form is being saved, the page renders before the new values
	 * are readable via get_plugin_setting(), so prefer the just-posted value.
	 */
	private function setting_or_posted( $name ) {
		$posted_key = '_gform_setting_' . $name;
		if ( is_admin() && isset( $_POST[ $posted_key ] ) && current_user_can( $this->_capabilities_settings_page ) ) {
			return sanitize_text_field( wp_unslash( $_POST[ $posted_key ] ) );
		}
		return $this->get_plugin_setting( $name );
	}

	// ─────────────────────────────────────────────────────────────────────────
	// Feed settings (Form → Settings → CRM Lead Sync → Add New)
	// ─────────────────────────────────────────────────────────────────────────

	public function can_create_feed() {
		return $this->crm_url() && $this->api_key();
	}

	public function configure_addon_message() {
		$url = admin_url( 'admin.php?page=gf_settings&subview=' . $this->_slug );
		return sprintf( esc_html__( 'To send entries to the CRM, first add your CRM URL and API key in %sCRM Lead Sync settings%s.', 'crm-lead-sync' ), '<a href="' . esc_url( $url ) . '">', '</a>' );
	}

	public function feed_settings_fields() {
		return array(
			array(
				'title'  => esc_html__( 'Feed', 'crm-lead-sync' ),
				'fields' => array(
					array(
						'name'          => 'feedName',
						'label'         => esc_html__( 'Name', 'crm-lead-sync' ),
						'type'          => 'text',
						'class'         => 'medium',
						'required'      => true,
						'default_value' => $this->get_default_feed_name(),
					),
				),
			),
			array(
				'title'       => esc_html__( 'Contact fields', 'crm-lead-sync' ),
				'description' => esc_html__( 'Choose which form field fills each CRM field. Map at least a name, email or phone. For a Name or Address field, pick its parts (e.g. "Name (First)").', 'crm-lead-sync' ),
				'fields'      => array(
					array(
						'name'      => 'contactFields',
						'label'     => esc_html__( 'Map fields', 'crm-lead-sync' ),
						'type'      => 'field_map',
						'field_map' => $this->contact_field_map(),
					),
				),
			),
			$this->crm_custom_fields_section(),
			array(
				'title'       => esc_html__( 'Tracking fields (optional)', 'crm-lead-sync' ),
				'description' => esc_html__( 'Not needed with the tracking script: UTM parameters, ad group, ad, click IDs, fbc and fbp are added automatically. Map these only to override them from your own hidden fields.', 'crm-lead-sync' ),
				'fields'      => array(
					array(
						'name'      => 'trackingFields',
						'label'     => esc_html__( 'Map fields', 'crm-lead-sync' ),
						'type'      => 'field_map',
						'field_map' => $this->tracking_field_map(),
					),
				),
			),
			array(
				'title'       => esc_html__( 'Other fields', 'crm-lead-sync' ),
				'description' => esc_html__( 'Send extra form fields to the CRM. They appear on the lead under "Other form fields".', 'crm-lead-sync' ),
				'fields'      => array(
					array(
						'name'      => 'customFields',
						'label'     => esc_html__( 'Custom fields', 'crm-lead-sync' ),
						'type'      => 'generic_map',
						'key_field' => array(
							'title'        => esc_html__( 'Name in CRM', 'crm-lead-sync' ),
							'allow_custom' => true,
							'choices'      => $this->generic_key_choices(),
						),
						'value_field' => array(
							'title'        => esc_html__( 'Form field', 'crm-lead-sync' ),
							'allow_custom' => false,
						),
					),
					array(
						'name'    => 'options',
						'label'   => esc_html__( 'Options', 'crm-lead-sync' ),
						'type'    => 'checkbox',
						'choices' => array(
							array(
								'name'          => 'sendAllFields',
								'label'         => esc_html__( 'Also send every unmapped field (by its label)', 'crm-lead-sync' ),
								'default_value' => 1,
							),
						),
					),
				),
			),
			array(
				'title'  => esc_html__( 'Conditions', 'crm-lead-sync' ),
				'fields' => array(
					array(
						'name'           => 'feedCondition',
						'label'          => esc_html__( 'Conditional logic', 'crm-lead-sync' ),
						'type'           => 'feed_condition',
						'checkbox_label' => esc_html__( 'Only send entries that match these conditions', 'crm-lead-sync' ),
						'instructions'   => esc_html__( 'Send to the CRM if', 'crm-lead-sync' ),
					),
				),
			),
		);
	}

	private function crm_custom_fields_section() {
		$fields = $this->get_crm_custom_fields();
		$crm    = untrailingslashit( $this->crm_url() );
		$where  = '<a href="' . esc_url( $crm . '/settings' ) . '" target="_blank" rel="noopener">' . esc_html__( 'CRM → Settings → Custom lead fields', 'crm-lead-sync' ) . '</a>';

		if ( null === $fields ) {
			return array(
				'title'       => esc_html__( 'CRM custom fields', 'crm-lead-sync' ),
				'description' => esc_html__( 'Could not load custom fields from the CRM. Check the connection in Forms → Settings → CRM Lead Sync.', 'crm-lead-sync' ) . $this->sync_button_html(),
				'fields'      => array(),
			);
		}
		if ( ! $fields ) {
			return array(
				'title'       => esc_html__( 'CRM custom fields', 'crm-lead-sync' ),
				'description' => sprintf( esc_html__( 'No custom fields yet. Add fields such as "Website or Instagram link" in %s, then click Sync.', 'crm-lead-sync' ), $where ) . $this->sync_button_html(),
				'fields'      => array(),
			);
		}

		$map = array();
		foreach ( $fields as $f ) {
			if ( empty( $f['key'] ) ) {
				continue;
			}
			$map[] = array(
				'name'     => 'cf_' . sanitize_key( $f['key'] ),
				'label'    => esc_html( isset( $f['label'] ) ? $f['label'] : $f['key'] ),
				'required' => false,
			);
		}
		return array(
			'title'       => esc_html__( 'CRM custom fields', 'crm-lead-sync' ),
			'description' => sprintf( esc_html__( 'These are the custom fields in your CRM. Pick the form field for each. Added or renamed a field in %s? Click Sync.', 'crm-lead-sync' ), $where ) . $this->sync_button_html(),
			'fields'      => array(
				array(
					'name'      => 'crmCustomFields',
					'label'     => esc_html__( 'Map fields', 'crm-lead-sync' ),
					'type'      => 'field_map',
					'field_map' => $map,
				),
			),
		);
	}

	private function contact_field_map() {
		$f = function ( $name, $label, $types = null ) {
			$row = array( 'name' => $name, 'label' => $label, 'required' => false );
			if ( $types ) {
				$row['field_type'] = $types;
			}
			return $row;
		};
		return array(
			$f( 'name', esc_html__( 'Full name', 'crm-lead-sync' ) ),
			$f( 'first_name', esc_html__( 'First name', 'crm-lead-sync' ) ),
			$f( 'last_name', esc_html__( 'Last name', 'crm-lead-sync' ) ),
			$f( 'email', esc_html__( 'Email', 'crm-lead-sync' ) ),
			$f( 'phone', esc_html__( 'Phone', 'crm-lead-sync' ) ),
			$f( 'company', esc_html__( 'Company', 'crm-lead-sync' ) ),
			$f( 'message', esc_html__( 'Message / notes', 'crm-lead-sync' ) ),
			$f( 'value', esc_html__( 'Deal value', 'crm-lead-sync' ) ),
			$f( 'city', esc_html__( 'City', 'crm-lead-sync' ) ),
			$f( 'state', esc_html__( 'State', 'crm-lead-sync' ) ),
			$f( 'zip', esc_html__( 'PIN / ZIP code', 'crm-lead-sync' ) ),
			$f( 'country', esc_html__( 'Country', 'crm-lead-sync' ) ),
		);
	}

	private function tracking_field_map() {
		$keys = array(
			'utm_source'  => 'UTM source',
			'utm_medium'  => 'UTM medium',
			'utm_campaign'=> 'UTM campaign',
			'utm_term'    => 'UTM term / keyword',
			'utm_content' => 'UTM content',
			'utm_id'      => 'Campaign ID',
			'utm_adgroup' => 'Ad group / ad set',
			'utm_ad'      => 'Ad',
			'gclid'       => 'gclid',
			'gbraid'      => 'gbraid',
			'wbraid'      => 'wbraid',
			'fbclid'      => 'fbclid',
			'fbc'         => 'fbc',
			'fbp'         => 'fbp',
			'event_id'    => 'Pixel event ID',
		);
		$map = array();
		foreach ( $keys as $name => $label ) {
			$map[] = array( 'name' => $name, 'label' => $label, 'required' => false );
		}
		return $map;
	}

	private function generic_key_choices() {
		$choices = array( array( 'label' => esc_html__( 'Enter a name…', 'crm-lead-sync' ), 'value' => '' ) );
		foreach ( (array) $this->get_crm_custom_fields() as $f ) {
			if ( ! empty( $f['key'] ) ) {
				$choices[] = array( 'label' => esc_html( $f['label'] ), 'value' => $f['key'] );
			}
		}
		foreach ( array( 'Budget', 'Service', 'Product', 'Preferred time' ) as $suggestion ) {
			$choices[] = array( 'label' => $suggestion, 'value' => $suggestion );
		}
		return $choices;
	}

	public function feed_list_columns() {
		return array(
			'feedName' => esc_html__( 'Name', 'crm-lead-sync' ),
			'mapped'   => esc_html__( 'Mapped fields', 'crm-lead-sync' ),
		);
	}

	public function get_column_value_mapped( $feed ) {
		$fields = array_filter( (array) $this->get_field_map_fields( $feed, 'contactFields' ) );
		return $fields ? esc_html( implode( ', ', array_keys( $fields ) ) ) : esc_html__( 'Automatic (by label)', 'crm-lead-sync' );
	}

	// ─────────────────────────────────────────────────────────────────────────
	// Tracking capture (runs during the visitor's request)
	// ─────────────────────────────────────────────────────────────────────────

	/** Saves tracking cookies + URL params to entry meta so background sending still has them. */
	public function capture_tracking( $entry, $form ) {
		$data = array();

		$cookie = function ( $name ) {
			return isset( $_COOKIE[ $name ] ) ? sanitize_text_field( wp_unslash( $_COOKIE[ $name ] ) ) : '';
		};

		// Last-touch from crm-track.js
		$last = json_decode( isset( $_COOKIE['_crm_lt'] ) ? wp_unslash( $_COOKIE['_crm_lt'] ) : '', true );
		if ( is_array( $last ) ) {
			foreach ( $last as $k => $v ) {
				if ( 'ts' !== $k && is_scalar( $v ) && '' !== $v ) {
					$data[ sanitize_key( $k ) ] = sanitize_text_field( (string) $v );
				}
			}
		}

		// Fallback: params on the page the form was submitted from, then the HTTP referrer
		foreach ( array( rgar( $entry, 'source_url' ), isset( $_SERVER['HTTP_REFERER'] ) ? wp_unslash( $_SERVER['HTTP_REFERER'] ) : '' ) as $url ) {
			$query = wp_parse_url( (string) $url, PHP_URL_QUERY );
			if ( ! $query ) {
				continue;
			}
			parse_str( $query, $params );
			foreach ( self::URL_PARAMS as $p ) {
				if ( empty( $data[ $p ] ) && ! empty( $params[ $p ] ) && is_string( $params[ $p ] ) ) {
					$data[ $p ] = sanitize_text_field( $params[ $p ] );
				}
			}
		}

		$first = isset( $_COOKIE['_crm_ft'] ) ? wp_unslash( $_COOKIE['_crm_ft'] ) : '';
		if ( $first && is_array( json_decode( $first, true ) ) ) {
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

		gform_update_meta( $entry['id'], 'crm_lead_sync_tracking', wp_json_encode( $data ), $form['id'] );
	}

	private function get_tracking( $entry ) {
		$raw = gform_get_meta( $entry['id'], 'crm_lead_sync_tracking' );
		$data = $raw ? json_decode( $raw, true ) : null;
		return is_array( $data ) ? $data : array();
	}

	// ─────────────────────────────────────────────────────────────────────────
	// Sending
	// ─────────────────────────────────────────────────────────────────────────

	public function process_feed( $feed, $entry, $form ) {
		$result = $this->send_entry( $feed, $entry, $form );
		if ( is_wp_error( $result ) ) {
			$this->add_feed_error( $result->get_error_message(), $feed, $entry, $form );
			return $entry;
		}
		$this->add_note( $entry['id'], sprintf( esc_html__( 'Sent to CRM (lead %s).', 'crm-lead-sync' ), $result ), 'success' );
		return $entry;
	}

	/** Builds the payload for one entry. Public so other code can reuse it. */
	public function build_payload( $feed, $entry, $form ) {
		$payload = array();
		$used    = array();

		// 1. Mapped contact + tracking fields
		foreach ( array( 'contactFields', 'trackingFields' ) as $map_name ) {
			foreach ( (array) $this->get_field_map_fields( $feed, $map_name ) as $key => $field_id ) {
				if ( '' === (string) $field_id ) {
					continue;
				}
				$value = $this->get_field_value( $form, $entry, $field_id );
				if ( '' !== (string) $value ) {
					$payload[ $key ] = $value;
				}
				$used[ (string) intval( $field_id ) ] = true;
			}
		}

		// 2a. CRM custom fields → sent as { custom: { key: value } }
		$custom = array();
		foreach ( (array) $this->get_field_map_fields( $feed, 'crmCustomFields' ) as $name => $field_id ) {
			if ( '' === (string) $field_id || 0 !== strpos( $name, 'cf_' ) ) {
				continue;
			}
			$value = $this->get_field_value( $form, $entry, $field_id );
			if ( '' !== (string) $value ) {
				$custom[ substr( $name, 3 ) ] = $value;
			}
			$used[ (string) intval( $field_id ) ] = true;
		}

		// 2b. Custom key → field pairs
		foreach ( (array) $this->get_generic_map_fields( $feed, 'customFields' ) as $key => $field_id ) {
			if ( '' === (string) $key || '' === (string) $field_id ) {
				continue;
			}
			$value = $this->get_field_value( $form, $entry, $field_id );
			if ( '' !== (string) $value ) {
				$payload[ $key ] = $value;
			}
			$used[ (string) intval( $field_id ) ] = true;
		}

		// 3. Everything else, by label (the CRM matches labels like "Email" or "Phone" itself)
		if ( rgars( $feed, 'meta/sendAllFields' ) ) {
			foreach ( $form['fields'] as $field ) {
				if ( isset( $used[ (string) $field->id ] ) || in_array( $field->type, array( 'html', 'section', 'page', 'captcha', 'honeypot', 'consent' ), true ) ) {
					continue;
				}
				if ( 'name' === $field->type ) {
					$this->fill( $payload, 'first_name', rgar( $entry, $field->id . '.3' ) );
					$this->fill( $payload, 'last_name', rgar( $entry, $field->id . '.6' ) );
					continue;
				}
				if ( 'address' === $field->type ) {
					$this->fill( $payload, 'city', rgar( $entry, $field->id . '.3' ) );
					$this->fill( $payload, 'state', rgar( $entry, $field->id . '.4' ) );
					$this->fill( $payload, 'zip', rgar( $entry, $field->id . '.5' ) );
					$this->fill( $payload, 'country', rgar( $entry, $field->id . '.6' ) );
					continue;
				}
				$label = $field->adminLabel ? $field->adminLabel : $field->label;
				if ( preg_match( '/\bcrm-([a-z0-9_]+)/', (string) $field->cssClass, $m ) ) {
					$label = $m[1];
				}
				$value = $field->get_value_export( $entry );
				if ( '' !== (string) $label && '' !== (string) $value ) {
					$this->fill( $payload, $label, $value );
				}
			}
		}

		// 4. Tracking captured at submission (mapped hidden fields win)
		foreach ( $this->get_tracking( $entry ) as $k => $v ) {
			$this->fill( $payload, $k, $v );
		}

		// 5. Entry context
		$this->fill( $payload, 'landing_page', rgar( $entry, 'source_url' ) );
		$payload['page_url']   = rgar( $entry, 'source_url' );
		$payload['client_ip']  = rgar( $entry, 'ip' );
		$payload['user_agent'] = rgar( $entry, 'user_agent' );
		$payload['form_name']  = $form['title'];
		$this->fill( $payload, 'event_id', 'gf_' . $entry['id'] );
		$payload['gf_entry_id'] = (string) $entry['id'];
		$payload['site']        = home_url();
		if ( $custom ) {
			$payload['custom'] = $custom;
		}

		/**
		 * Filter the data sent to the CRM.
		 *
		 * @param array $payload Field name => value.
		 * @param array $feed, $entry, $form
		 */
		return apply_filters( 'crm_lead_sync_payload', $payload, $feed, $entry, $form );
	}

	private function fill( array &$payload, $key, $value ) {
		if ( ( ! isset( $payload[ $key ] ) || '' === (string) $payload[ $key ] ) && '' !== (string) $value && null !== $value ) {
			$payload[ $key ] = is_scalar( $value ) ? (string) $value : wp_json_encode( $value );
		}
	}

	/** @return string|WP_Error CRM lead ID on success. */
	public function send_entry( $feed, $entry, $form ) {
		$payload = $this->build_payload( $feed, $entry, $form );
		$this->log_debug( __METHOD__ . '(): sending entry ' . $entry['id'] . ' => ' . print_r( $payload, true ) );

		$res = wp_remote_post(
			$this->crm_url() . '/api/leads/inbound',
			array(
				'timeout' => 15,
				'headers' => array(
					'Content-Type' => 'application/json',
					'X-CRM-Key'    => $this->api_key(),
				),
				'body'    => wp_json_encode( $payload ),
			)
		);

		if ( is_wp_error( $res ) ) {
			return new WP_Error( 'crm_unreachable', sprintf( __( 'Could not reach the CRM: %s', 'crm-lead-sync' ), $res->get_error_message() ) );
		}
		$code = wp_remote_retrieve_response_code( $res );
		$body = json_decode( wp_remote_retrieve_body( $res ), true );
		if ( $code < 200 || $code >= 300 || empty( $body['id'] ) ) {
			$msg = is_array( $body ) && ! empty( $body['error'] ) ? $body['error'] : 'HTTP ' . $code;
			return new WP_Error( 'crm_rejected', sprintf( __( 'CRM rejected the entry: %s', 'crm-lead-sync' ), $msg ) );
		}

		gform_update_meta( $entry['id'], 'crm_lead_sync_lead_id', $body['id'], $form['id'] );
		return (string) $body['id'];
	}

	// ─────────────────────────────────────────────────────────────────────────
	// Entry detail: tracking box + "Send again"
	// ─────────────────────────────────────────────────────────────────────────

	public function register_meta_box( $meta_boxes, $entry, $form ) {
		if ( $this->get_active_feeds( $form['id'] ) ) {
			$meta_boxes[ $this->_slug ] = array(
				'title'    => esc_html__( 'CRM Lead Sync', 'crm-lead-sync' ),
				'callback' => array( $this, 'render_meta_box' ),
				'context'  => 'side',
			);
		}
		return $meta_boxes;
	}

	public function render_meta_box( $args ) {
		$entry    = $args['entry'];
		$lead_id  = gform_get_meta( $entry['id'], 'crm_lead_sync_lead_id' );
		$tracking = $this->get_tracking( $entry );

		echo '<p><strong>' . esc_html__( 'Status:', 'crm-lead-sync' ) . '</strong> ';
		echo $lead_id
			? esc_html( sprintf( __( 'Sent (lead %s)', 'crm-lead-sync' ), $lead_id ) )
			: esc_html__( 'Not sent yet', 'crm-lead-sync' );
		echo '</p>';

		$show = array( 'utm_source', 'utm_medium', 'utm_campaign', 'utm_adgroup', 'utm_ad', 'utm_term', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'fbc', 'fbp', 'ga_client_id', 'landing_page' );
		$rows = array_intersect_key( $tracking, array_flip( $show ) );
		if ( $rows ) {
			echo '<table class="widefat striped" style="font-size:12px"><tbody>';
			foreach ( $rows as $k => $v ) {
				echo '<tr><td>' . esc_html( $k ) . '</td><td style="word-break:break-all">' . esc_html( $v ) . '</td></tr>';
			}
			echo '</tbody></table>';
		} else {
			echo '<p>' . esc_html__( 'No ad tracking captured for this entry.', 'crm-lead-sync' ) . '</p>';
		}

		$url = wp_nonce_url(
			admin_url( 'admin-post.php?action=crm_lead_sync_resend&entry_id=' . absint( $entry['id'] ) ),
			'crm_lead_sync_resend_' . $entry['id']
		);
		echo '<p><a class="button" href="' . esc_url( $url ) . '">' . esc_html__( 'Send to CRM again', 'crm-lead-sync' ) . '</a></p>';
	}

	public function handle_resend() {
		$entry_id = isset( $_GET['entry_id'] ) ? absint( $_GET['entry_id'] ) : 0;
		check_admin_referer( 'crm_lead_sync_resend_' . $entry_id );
		if ( ! GFCommon::current_user_can_any( 'gravityforms_edit_entries' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'crm-lead-sync' ) );
		}

		$entry = GFAPI::get_entry( $entry_id );
		if ( is_wp_error( $entry ) ) {
			wp_die( esc_html( $entry->get_error_message() ) );
		}
		$form = GFAPI::get_form( $entry['form_id'] );

		$sent = 0;
		foreach ( $this->get_active_feeds( $form['id'] ) as $feed ) {
			if ( ! $this->is_feed_condition_met( $feed, $form, $entry ) ) {
				continue;
			}
			$result = $this->send_entry( $feed, $entry, $form );
			if ( is_wp_error( $result ) ) {
				$this->add_note( $entry_id, $result->get_error_message(), 'error' );
			} else {
				$this->add_note( $entry_id, sprintf( esc_html__( 'Re-sent to CRM (lead %s).', 'crm-lead-sync' ), $result ), 'success' );
				$sent++;
			}
		}

		wp_safe_redirect( wp_get_referer() ? wp_get_referer() : admin_url( 'admin.php?page=gf_entries' ) );
		exit;
	}
}
