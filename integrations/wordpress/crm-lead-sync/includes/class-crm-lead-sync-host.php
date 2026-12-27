<?php
/**
 * What the form sync engine needs from this plugin: the CRM connection, its settings screen, and how Gravity Forms
 * (which has its own add-on here, with feeds) fits in.
 */

defined( 'ABSPATH' ) || exit;

class CRM_Lead_Sync_Host {

	const PAGE     = 'crm-lead-sync';
	const SETTINGS = 'crm-lead-sync-settings';
	const OPTION   = 'crm_lead_sync_connection'; // { crm_url, api_key (encrypted), load_tracking }

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_init', function () {
			// Set up in 1.x: copy the connection out of Gravity Forms' settings, once
			if ( ! get_option( self::OPTION ) && self::configured() ) {
				$c = self::conn();
				self::store( $c['crm_url'], $c['api_key'], $c['load_tracking'] );
			}
		} );
		add_action( 'admin_post_crm_lead_sync_settings', array( __CLASS__, 'save_settings' ) );
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'tracking_script' ), 1 );
		// DBS Easy Form can sync other form plugins too: tell it which forms are already sent from here
		add_filter( 'dbs_form_sync_handled', array( __CLASS__, 'claims' ), 10, 3 );
		add_filter( 'plugin_action_links_' . plugin_basename( CRM_LEAD_SYNC_FILE ), function ( $links ) {
			array_unshift( $links, '<a href="' . esc_url( self::settings_url() ) . '">' . esc_html__( 'Settings', 'crm-lead-sync' ) . '</a>' );
			return $links;
		} );
	}

	public static function menu() {
		add_menu_page( self::title(), self::title(), 'manage_options', self::PAGE, array( 'CRM_Lead_Sync_Screens', 'page' ), 'dashicons-groups', 31 );
		add_submenu_page( self::PAGE, __( 'Forms', 'crm-lead-sync' ), __( 'Forms', 'crm-lead-sync' ), 'manage_options', self::PAGE, array( 'CRM_Lead_Sync_Screens', 'page' ) );
		add_submenu_page( self::PAGE, __( 'Settings', 'crm-lead-sync' ), __( 'Settings', 'crm-lead-sync' ), 'manage_options', self::SETTINGS, array( __CLASS__, 'settings_page' ) );
	}

	// ── Connection ──

	/** @return array{crm_url:string,api_key:string,load_tracking:bool} */
	public static function conn() {
		$c = get_option( self::OPTION );
		if ( is_array( $c ) && ! empty( $c['crm_url'] ) && '' !== self::decrypt( $c['api_key'] ) ) {
			return array( 'crm_url' => $c['crm_url'], 'api_key' => self::decrypt( $c['api_key'] ), 'load_tracking' => ! empty( $c['load_tracking'] ) );
		}
		// Set up in an earlier version, when the settings lived in Gravity Forms only
		$gf = crm_lead_sync();
		$s  = $gf ? (array) $gf->get_plugin_settings() : array();
		return array(
			'crm_url'       => isset( $s['crm_url'] ) ? untrailingslashit( trim( (string) $s['crm_url'] ) ) : '',
			'api_key'       => isset( $s['api_key'] ) ? trim( (string) $s['api_key'] ) : '',
			'load_tracking' => ! empty( $s['load_tracking_script'] ),
		);
	}

	/** Saved from either screen (here or Forms → Settings → CRM Lead Sync); both read the same connection. */
	public static function store( $url, $key, $track ) {
		update_option( self::OPTION, array( 'crm_url' => untrailingslashit( esc_url_raw( trim( (string) $url ) ) ), 'api_key' => self::encrypt( trim( (string) $key ) ), 'load_tracking' => (bool) $track ) );
		delete_option( 'crm_lead_sync_meta' );
	}

	private static function cipher_key() {
		return hash( 'sha256', wp_salt( 'secure_auth' ) . '|crm-lead-sync', true );
	}

	private static function encrypt( $v ) {
		if ( '' === $v || ! function_exists( 'openssl_encrypt' ) ) {
			return $v;
		}
		$iv  = random_bytes( 12 );
		$tag = '';
		$ct  = openssl_encrypt( $v, 'aes-256-gcm', self::cipher_key(), OPENSSL_RAW_DATA, $iv, $tag );
		return false === $ct ? $v : 'enc1:' . base64_encode( $iv . $tag . $ct ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode
	}

	private static function decrypt( $v ) {
		$v = (string) $v;
		if ( 0 !== strpos( $v, 'enc1:' ) ) {
			return $v;
		}
		$raw = base64_decode( substr( $v, 5 ), true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode
		if ( ! $raw || strlen( $raw ) < 29 || ! function_exists( 'openssl_decrypt' ) ) {
			return '';
		}
		$pt = openssl_decrypt( substr( $raw, 28 ), 'aes-256-gcm', self::cipher_key(), OPENSSL_RAW_DATA, substr( $raw, 0, 12 ), substr( $raw, 12, 16 ) );
		return false === $pt ? '' : $pt;
	}

	public static function configured() {
		$c = self::conn();
		return '' !== $c['crm_url'] && '' !== $c['api_key'];
	}

	private static function request( $method, $body, $timeout ) {
		$c   = self::conn();
		$res = wp_remote_request( $c['crm_url'] . '/api/leads/inbound', array(
			'method'  => $method,
			'timeout' => $timeout,
			'headers' => array( 'X-CRM-Key' => $c['api_key'], 'Accept' => 'application/json', 'Content-Type' => 'application/json' ),
			'body'    => null === $body ? null : wp_json_encode( $body, JSON_INVALID_UTF8_SUBSTITUTE ),
		) );
		if ( is_wp_error( $res ) ) {
			/* translators: %s: reason */
			return new WP_Error( 'crm_unreachable', sprintf( __( 'Could not reach the CRM: %s', 'crm-lead-sync' ), $res->get_error_message() ) );
		}
		$code = (int) wp_remote_retrieve_response_code( $res );
		$json = json_decode( wp_remote_retrieve_body( $res ), true );
		if ( 401 === $code ) {
			return new WP_Error( 'crm_key', __( 'The CRM rejected the API key. Copy it again from the CRM settings.', 'crm-lead-sync' ), array( 'status' => 401 ) );
		}
		if ( $code < 200 || $code >= 300 || ! is_array( $json ) ) {
			/* translators: %d: HTTP status */
			return new WP_Error( 'crm_rejected', is_array( $json ) && ! empty( $json['error'] ) ? (string) $json['error'] : sprintf( __( 'Unexpected response from the CRM (HTTP %d). Check the CRM URL.', 'crm-lead-sync' ), $code ), array( 'status' => $code ) );
		}
		return $json;
	}

	/** @return string|WP_Error the CRM's lead id */
	public static function send( array $payload ) {
		$r = self::request( 'POST', $payload, 20 );
		return is_wp_error( $r ) ? $r : ( empty( $r['id'] ) ? new WP_Error( 'crm_rejected', __( 'The CRM didn’t confirm the lead.', 'crm-lead-sync' ) ) : (string) $r['id'] );
	}

	/** The CRM's name, custom fields, stages and team. $refresh = false reads the last known answer (asks once if there is none). */
	public static function meta( $refresh ) {
		$m = get_option( 'crm_lead_sync_meta' );
		if ( ! $refresh && ( is_array( $m ) || get_transient( 'crm_lead_sync_meta_wait' ) ) ) {
			return is_array( $m ) ? $m : null;
		}
		if ( ! self::configured() ) {
			return null;
		}
		$r = self::request( 'GET', null, 10 );
		if ( is_wp_error( $r ) ) {
			set_transient( 'crm_lead_sync_meta_wait', 1, MINUTE_IN_SECONDS );
			return $r;
		}
		$m = array( 'brand' => isset( $r['brand'] ) ? sanitize_text_field( $r['brand'] ) : 'CRM', 'customFields' => array(), 'stages' => array(), 'team' => array() );
		foreach ( ( isset( $r['customFields'] ) ? (array) $r['customFields'] : array() ) as $f ) {
			if ( ! empty( $f['key'] ) ) {
				$m['customFields'][] = array( 'key' => sanitize_key( $f['key'] ), 'label' => sanitize_text_field( isset( $f['label'] ) ? $f['label'] : $f['key'] ) );
			}
		}
		foreach ( array( 'stages', 'team' ) as $k ) {
			foreach ( ( isset( $r[ $k ] ) ? (array) $r[ $k ] : array() ) as $x ) {
				if ( ! empty( $x['id'] ) ) {
					$m[ $k ][] = array( 'id' => sanitize_text_field( $x['id'] ), 'name' => sanitize_text_field( isset( $x['name'] ) ? $x['name'] : $x['id'] ) );
				}
			}
		}
		update_option( 'crm_lead_sync_meta', $m, false );
		return $m;
	}

	public static function ip() {
		return (string) apply_filters( 'crm_lead_sync_client_ip', isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '' );
	}

	public static function tracking_script() {
		$c = self::conn();
		if ( $c['load_tracking'] && $c['crm_url'] ) {
			wp_enqueue_script( 'crm-track', $c['crm_url'] . '/crm-track.js', array(), null, array( 'strategy' => 'async', 'in_footer' => false ) ); // phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion
		}
	}

	// ── Gravity Forms and DBS Easy Form ──

	/** Gravity Forms entries go through this plugin's feeds, never through the engine. */
	public static function handled_elsewhere( $source, $form_id ) {
		return 'gravity' === $source ? __( 'Uses feeds', 'crm-lead-sync' ) : '';
	}

	/** Text shown instead of the form list. */
	public static function source_note( $source ) {
		if ( 'gravity' !== $source ) {
			return '';
		}
		/* translators: %s: link to the list of Gravity Forms */
		return sprintf( __( 'Open a form in %s → Settings → CRM Lead Sync → Add New. Each entry’s notes show whether it reached the CRM.', 'crm-lead-sync' ), '<a href="' . esc_url( admin_url( 'admin.php?page=gf_edit_forms' ) ) . '">Gravity Forms</a>' );
	}

	/** Is this form already sent to the CRM by this plugin? */
	public static function claims( $handled, $source, $form_id ) {
		if ( $handled || ! self::configured() ) {
			return $handled;
		}
		if ( 'gravity' === $source ) {
			$gf = crm_lead_sync();
			return $gf && $gf->get_active_feeds( (int) $form_id );
		}
		$f = CRM_Lead_Sync_Engine::form( $source, $form_id );
		return (bool) $f['on'];
	}

	// ── Screens ──

	public static function title() {
		return 'CRM Lead Sync';
	}

	public static function settings_url() {
		return admin_url( 'admin.php?page=' . self::SETTINGS );
	}

	public static function open() {
		echo '<div class="wrap"><hr class="wp-header-end">'; // WordPress puts other plugins' notices here, not inside our headings
	}

	public static function close() {
		echo '</div>';
	}

	public static function save_settings() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'crm-lead-sync' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'crm_lead_sync_settings' );
		$old = self::conn();
		$url = isset( $_POST['crm_url'] ) ? untrailingslashit( esc_url_raw( trim( sanitize_text_field( wp_unslash( $_POST['crm_url'] ) ) ) ) ) : '';
		$key = isset( $_POST['api_key'] ) ? trim( sanitize_text_field( wp_unslash( $_POST['api_key'] ) ) ) : '';
		$key = '' !== $key ? $key : $old['api_key']; // a blank box keeps the saved key, which is never shown again
		self::store( $url, $key, ! empty( $_POST['load_tracking'] ) );
		$gf = crm_lead_sync();
		if ( $gf ) {
			$gf->update_plugin_settings( array_merge( (array) $gf->get_plugin_settings(), array( 'crm_url' => $url, 'api_key' => $key, 'load_tracking_script' => empty( $_POST['load_tracking'] ) ? '0' : '1' ) ) );
		}
		self::meta( true );
		wp_safe_redirect( add_query_arg( 'saved', '1', self::settings_url() ) );
		exit;
	}

	public static function settings_page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		$c = self::conn();
		$m = self::configured() ? self::meta( true ) : null;
		// Tracking is on unless someone turned it off
		$track = $c['load_tracking'] || ! self::configured();
		?>
		<div class="wrap">
			<h1><?php esc_html_e( 'CRM Lead Sync settings', 'crm-lead-sync' ); ?></h1>
			<?php if ( is_wp_error( $m ) ) : ?>
				<div class="notice inline notice-error"><p><?php echo esc_html( $m->get_error_message() ); ?></p></div>
			<?php elseif ( $m ) : ?>
				<div class="notice inline notice-success"><p><?php
				/* translators: %s: CRM name */
				echo esc_html( sprintf( __( 'Connected to %s.', 'crm-lead-sync' ), $m['brand'] ) );
				?> <a href="<?php echo esc_url( admin_url( 'admin.php?page=' . self::PAGE ) ); ?>"><?php esc_html_e( 'Choose which forms to send', 'crm-lead-sync' ); ?></a></p></div>
			<?php endif; ?>
			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>" autocomplete="off">
				<input type="hidden" name="action" value="crm_lead_sync_settings">
				<?php wp_nonce_field( 'crm_lead_sync_settings' ); ?>
				<table class="form-table" role="presentation">
					<tr><th scope="row"><label for="crmls-url"><?php esc_html_e( 'CRM URL', 'crm-lead-sync' ); ?></label></th>
						<td><input id="crmls-url" class="regular-text" type="url" name="crm_url" required value="<?php echo esc_attr( $c['crm_url'] ); ?>" placeholder="https://crm.yourdomain.com">
						<p class="description"><?php esc_html_e( 'Both values are in your CRM under Settings → Website & tracking.', 'crm-lead-sync' ); ?></p></td></tr>
					<tr><th scope="row"><label for="crmls-key"><?php esc_html_e( 'API key', 'crm-lead-sync' ); ?></label></th>
						<td><input id="crmls-key" class="regular-text" type="password" name="api_key" autocomplete="new-password" value="" placeholder="<?php echo $c['api_key'] ? esc_attr__( 'Saved (type to replace)', 'crm-lead-sync' ) : 'crm_…'; ?>"></td></tr>
					<tr><th scope="row"><?php esc_html_e( 'Website tracking', 'crm-lead-sync' ); ?></th>
						<td><label><input type="checkbox" name="load_tracking" value="1" <?php checked( $track ); ?>> <?php esc_html_e( 'Load the CRM tracking script on every page (recommended)', 'crm-lead-sync' ); ?></label>
						<p class="description"><?php esc_html_e( 'Remembers the campaign, ad and click IDs for 90 days, so a lead is credited to the ad even if the visitor looks around first.', 'crm-lead-sync' ); ?></p></td></tr>
				</table>
				<?php submit_button( __( 'Save settings', 'crm-lead-sync' ) ); ?>
			</form>
		</div>
		<?php
	}
}
