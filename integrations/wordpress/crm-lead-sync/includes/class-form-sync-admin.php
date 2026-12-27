<?php
/**
 * Screens for syncing other form plugins: the forms on this site, one form's settings, and the delivery log.
 * Shared with DBS Easy Form (its copy is generated from this file by that repo's sync-engine.py).
 */

defined( 'ABSPATH' ) || exit;

class CRM_Lead_Sync_Screens {

	public static function init() {
		add_action( 'admin_post_crm_lead_sync_form', array( __CLASS__, 'save' ) );
		add_action( 'admin_post_crm_lead_sync_do', array( __CLASS__, 'action' ) );
	}

	private static function url( array $args = array() ) {
		return add_query_arg( array_map( 'rawurlencode', $args ), admin_url( 'admin.php?page=' . CRM_Lead_Sync_Host::PAGE ) );
	}

	private static function guard( $nonce ) {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'You are not allowed to do this.', 'crm-lead-sync' ), '', array( 'response' => 403 ) );
		}
		check_admin_referer( $nonce );
	}

	private static function back( array $args ) {
		wp_safe_redirect( self::url( $args ) );
		exit;
	}

	/** A small form with one button: changes are always POSTs with a nonce. */
	private static function button( $do, $label, array $hidden = array(), $class = 'button', $confirm = '' ) {
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" class="fs-inline"' . ( $confirm ? ' onsubmit="return confirm(' . esc_attr( wp_json_encode( $confirm ) ) . ')"' : '' ) . '>';
		wp_nonce_field( 'crm_lead_sync_do' );
		foreach ( array( 'action' => 'crm_lead_sync_do', 'do' => $do ) + $hidden as $k => $v ) {
			echo '<input type="hidden" name="' . esc_attr( $k ) . '" value="' . esc_attr( $v ) . '">';
		}
		echo '<button type="submit" class="' . esc_attr( $class ) . '">' . esc_html( $label ) . '</button></form>';
	}

	public static function action() {
		self::guard( 'crm_lead_sync_do' );
		$p   = wp_unslash( $_POST ); // phpcs:ignore WordPress.Security.NonceVerification -- checked in guard()
		$do  = isset( $p['do'] ) ? sanitize_key( $p['do'] ) : '';
		$src = isset( $p['source'] ) ? sanitize_key( $p['source'] ) : '';
		$fid = isset( $p['form'] ) ? sanitize_text_field( $p['form'] ) : '';
		$id  = isset( $p['id'] ) ? absint( $p['id'] ) : 0;
		switch ( $do ) {
			case 'on':
			case 'off':
				if ( isset( CRM_Lead_Sync_Sources::all()[ $src ] ) && '' !== $fid ) {
					CRM_Lead_Sync_Engine::save_form( $src, $fid, array( 'on' => 'on' === $do ? 1 : 0 ) );
				}
				self::back( array( 'msg' => $do ) );
				break;
			case 'all':
				update_option( CRM_Lead_Sync_Engine::ALL, empty( $p['value'] ) ? 0 : 1 );
				self::back( array( 'msg' => 'saved' ) );
				break;
			case 'fields':
				$r = CRM_Lead_Sync_Host::meta( true );
				self::back( array( 'source' => $src, 'form' => $fid, 'msg' => is_wp_error( $r ) || ! $r ? 'nofields' : 'fields' ) );
				break;
			case 'resend':
				self::back( array( 'view' => 'log', 'msg' => CRM_Lead_Sync_Engine::resend( $id ) ? 'sent' : 'notsent' ) );
				break;
			case 'delete':
				global $wpdb;
				$wpdb->delete( CRM_Lead_Sync_Engine::table(), array( 'id' => $id ) );
				self::back( array( 'view' => 'log', 'msg' => 'deleted' ) );
		}
		self::back( array() );
	}

	public static function save() {
		self::guard( 'crm_lead_sync_form' );
		$p   = wp_unslash( $_POST ); // phpcs:ignore WordPress.Security.NonceVerification -- checked in guard()
		$src = isset( $p['source'] ) ? sanitize_key( $p['source'] ) : '';
		$fid = isset( $p['form'] ) ? sanitize_text_field( $p['form'] ) : '';
		if ( ! isset( CRM_Lead_Sync_Sources::all()[ $src ] ) || '' === $fid ) {
			self::back( array() );
		}
		$ok  = array_merge( array( 'none', 'label' ), array_keys( CRM_Lead_Sync_Engine::targets() ), array_keys( CRM_Lead_Sync_Engine::tracking_targets() ) );
		$map = array();
		// The field keys come as values, because PHP changes dots and brackets in array keys
		foreach ( ( isset( $p['fk'] ) ? (array) $p['fk'] : array() ) as $i => $key ) {
			$to = isset( $p['ft'][ $i ] ) ? (string) $p['ft'][ $i ] : '';
			if ( in_array( $to, $ok, true ) || preg_match( '/^custom:[a-z0-9_\-]+$/', $to ) ) {
				$map[ sanitize_text_field( $key ) ] = $to;
			}
		}
		$txt = function ( $k ) use ( $p ) {
			return isset( $p[ $k ] ) ? mb_substr( sanitize_text_field( $p[ $k ] ), 0, 300 ) : '';
		};
		$op = $txt( 'cond_op' );
		CRM_Lead_Sync_Engine::save_form( $src, $fid, array(
			'on'     => empty( $p['on'] ) ? 0 : 1,
			'map'    => $map,
			'others' => empty( $p['others'] ) ? 0 : 1,
			'stage'  => $txt( 'stage' ),
			'owner'  => $txt( 'owner' ),
			'tags'   => $txt( 'tags' ),
			'name'   => $txt( 'name' ),
			'cond'   => array( 'field' => $txt( 'cond_field' ), 'op' => in_array( $op, array( 'is', 'not', 'contains', 'filled' ), true ) ? $op : 'is', 'value' => $txt( 'cond_value' ) ),
		) );
		self::back( array( 'source' => $src, 'form' => $fid, 'msg' => 'saved' ) );
	}

	// ── Pages ──

	public static function page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			return;
		}
		// phpcs:disable WordPress.Security.NonceVerification
		$src  = isset( $_GET['source'] ) ? sanitize_key( $_GET['source'] ) : '';
		$fid  = isset( $_GET['form'] ) ? sanitize_text_field( wp_unslash( $_GET['form'] ) ) : '';
		$view = isset( $_GET['view'] ) ? sanitize_key( $_GET['view'] ) : '';
		$msg  = isset( $_GET['msg'] ) ? sanitize_key( $_GET['msg'] ) : '';
		// phpcs:enable
		$msgs = array(
			'on'       => __( 'Turned on. New entries now go to the CRM.', 'crm-lead-sync' ),
			'off'      => __( 'Turned off.', 'crm-lead-sync' ),
			'saved'    => __( 'Saved.', 'crm-lead-sync' ),
			'fields'   => __( 'Fields updated from the CRM.', 'crm-lead-sync' ),
			'nofields' => __( 'Couldn’t reach the CRM. Check the address and API key in Settings.', 'crm-lead-sync' ),
			'sent'     => __( 'Sent to the CRM.', 'crm-lead-sync' ),
			'notsent'  => __( 'Not sent. The reason is shown on the entry.', 'crm-lead-sync' ),
			'deleted'  => __( 'Deleted.', 'crm-lead-sync' ),
		);
		self::css();
		CRM_Lead_Sync_Host::open();
		if ( isset( $msgs[ $msg ] ) ) {
			$bad = in_array( $msg, array( 'nofields', 'notsent' ), true );
			echo '<div class="notice inline ' . ( $bad ? 'notice-error' : 'notice-success' ) . '" role="status"><p>' . esc_html( $msgs[ $msg ] ) . '</p></div>';
		}
		if ( ! CRM_Lead_Sync_Host::configured() ) {
			echo '<div class="notice inline notice-warning"><p>' . esc_html__( 'Connect your CRM first: nothing is sent until the CRM address and API key are saved.', 'crm-lead-sync' ) . ' <a href="' . esc_url( CRM_Lead_Sync_Host::settings_url() ) . '">' . esc_html__( 'Open settings', 'crm-lead-sync' ) . '</a></p></div>';
		}
		if ( 'log' === $view ) {
			self::log();
		} elseif ( isset( CRM_Lead_Sync_Sources::all()[ $src ] ) && '' !== $fid ) {
			self::edit( $src, $fid );
		} else {
			self::forms();
		}
		CRM_Lead_Sync_Host::close();
	}

	private static function css() {
		echo '<style>.fs-inline{display:inline-block;margin:0 4px 0 0}.fs-top{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:12px 0}.fs-top h1{margin:0;padding:0}.fs-group{margin:22px 0 8px;font-size:15px}.fs-t td,.fs-t th{vertical-align:middle}.fs-on{color:#00713a;font-weight:600}.fs-off{color:#646970}.fs-bad{color:#b32d2e}.fs-wide{overflow-x:auto}.fs-box{background:#fff;border:1px solid #dcdcde;border-radius:8px;padding:16px 20px;margin:14px 0;max-width:860px}.fs-box h2{margin:0 0 4px;font-size:15px}.fs-box p.description{margin:0 0 12px}.fs-row{display:flex;gap:16px;flex-wrap:wrap}.fs-row label{display:block;flex:1 1 220px}.fs-row label span{display:block;font-weight:600;margin-bottom:4px}.fs-row input,.fs-row select,.fs-map select{width:100%;max-width:none}.fs-map{width:100%;border-collapse:collapse}.fs-map td,.fs-map th{padding:7px 12px 7px 0;text-align:left;border-bottom:1px solid #f0f0f1}.fs-map td:first-child{width:45%}@media(max-width:600px){.fs-box{padding:12px}}</style>';
	}

	private static function forms() {
		$counts = CRM_Lead_Sync_Engine::counts();
		$all    = (bool) get_option( CRM_Lead_Sync_Engine::ALL );
		echo '<div class="fs-top"><div><h1>' . esc_html( CRM_Lead_Sync_Host::title() ) . '</h1><p>' . esc_html__( 'Send entries from the form plugins on this site to your CRM, with ad tracking.', 'crm-lead-sync' ) . '</p></div><a class="button" href="' . esc_url( self::url( array( 'view' => 'log' ) ) ) . '">' . esc_html__( 'Delivery log', 'crm-lead-sync' ) . '</a></div>';
		$found = 0;
		foreach ( CRM_Lead_Sync_Sources::all() as $src => $name ) {
			if ( ! CRM_Lead_Sync_Sources::active( $src ) ) {
				continue;
			}
			$found++;
			echo '<h2 class="fs-group">' . esc_html( $name ) . '</h2>';
			$note = CRM_Lead_Sync_Host::source_note( $src );
			if ( $note ) {
				echo '<p>' . wp_kses_post( $note ) . '</p>';
				continue;
			}
			$forms = CRM_Lead_Sync_Engine::forms( $src );
			if ( ! $forms ) {
				echo '<p>' . esc_html__( 'No forms found yet. If a form isn’t listed, submit it once and it will show here.', 'crm-lead-sync' ) . '</p>';
				continue;
			}
			echo '<div class="fs-wide"><table class="widefat striped fs-t"><thead><tr><th>' . esc_html__( 'Form', 'crm-lead-sync' ) . '</th><th>' . esc_html__( 'Status', 'crm-lead-sync' ) . '</th><th>' . esc_html__( 'Recent deliveries', 'crm-lead-sync' ) . '</th><th></th></tr></thead><tbody>';
			foreach ( $forms as $id => $title ) {
				$id   = (string) $id;
				$f    = CRM_Lead_Sync_Engine::form( $src, $id );
				$c    = ( isset( $counts[ $src . ':' . $id ] ) ? $counts[ $src . ':' . $id ] : array() ) + array( 'sent' => 0, 'pending' => 0, 'failed' => 0 );
				$else = CRM_Lead_Sync_Host::handled_elsewhere( $src, $id );
				$args = array( 'source' => $src, 'form' => $id );
				echo '<tr><td><strong><a href="' . esc_url( self::url( $args ) ) . '">' . esc_html( $title ) . '</a></strong></td><td>';
				if ( $else ) {
					echo esc_html( $else );
				} else {
					echo $f['on'] ? '<span class="fs-on">' . esc_html__( 'On', 'crm-lead-sync' ) . '</span>' : '<span class="fs-off">' . esc_html__( 'Off', 'crm-lead-sync' ) . '</span>';
				}
				/* translators: %d: number of entries */
				echo '</td><td>' . esc_html( sprintf( __( '%d sent', 'crm-lead-sync' ), $c['sent'] ) );
				if ( $c['pending'] ) {
					/* translators: %d: number of entries */
					echo ' · ' . esc_html( sprintf( __( '%d waiting', 'crm-lead-sync' ), $c['pending'] ) );
				}
				if ( $c['failed'] ) {
					/* translators: %d: number of entries */
					echo ' · <span class="fs-bad">' . esc_html( sprintf( __( '%d not sent', 'crm-lead-sync' ), $c['failed'] ) ) . '</span>';
				}
				echo '</td><td style="text-align:right;white-space:nowrap">';
				if ( ! $else ) {
					self::button( $f['on'] ? 'off' : 'on', $f['on'] ? __( 'Turn off', 'crm-lead-sync' ) : __( 'Turn on', 'crm-lead-sync' ), $args, $f['on'] ? 'button' : 'button button-primary' );
				}
				echo '<a class="button" href="' . esc_url( self::url( $args ) ) . '">' . esc_html__( 'Set up fields', 'crm-lead-sync' ) . '</a></td></tr>';
			}
			echo '</tbody></table></div>';
		}
		if ( ! $found ) {
			echo '<div class="fs-box"><p>' . esc_html__( 'No supported form plugin is active on this site. Supported:', 'crm-lead-sync' ) . ' ' . esc_html( implode( ', ', CRM_Lead_Sync_Sources::all() ) ) . '.</p></div>';
			return;
		}
		echo '<div class="fs-box"><h2>' . esc_html__( 'New forms', 'crm-lead-sync' ) . '</h2><p class="description">' . esc_html__( 'Send every form on the list above, including ones added later, unless you turned it off yourself. Leave this off if the site has forms that aren’t enquiries, such as sign-ups or job applications.', 'crm-lead-sync' ) . '</p>';
		echo '<p>' . ( $all ? '<span class="fs-on">' . esc_html__( 'On', 'crm-lead-sync' ) . '</span> ' : '<span class="fs-off">' . esc_html__( 'Off', 'crm-lead-sync' ) . '</span> ' );
		self::button( 'all', $all ? __( 'Stop sending new forms', 'crm-lead-sync' ) : __( 'Send every form', 'crm-lead-sync' ), array( 'value' => $all ? '' : '1' ) );
		echo '</p></div>';
	}

	private static function select( $name, array $options, $value, $label = '' ) {
		echo '<select name="' . esc_attr( $name ) . '"' . ( $label ? ' aria-label="' . esc_attr( $label ) . '"' : '' ) . '>';
		foreach ( $options as $k => $o ) {
			if ( is_array( $o ) ) {
				echo '<optgroup label="' . esc_attr( $k ) . '">';
				foreach ( $o as $kk => $l ) {
					echo '<option value="' . esc_attr( $kk ) . '"' . selected( (string) $value, (string) $kk, false ) . '>' . esc_html( $l ) . '</option>';
				}
				echo '</optgroup>';
			} else {
				echo '<option value="' . esc_attr( $k ) . '"' . selected( (string) $value, (string) $k, false ) . '>' . esc_html( $o ) . '</option>';
			}
		}
		echo '</select>';
	}

	private static function edit( $src, $fid ) {
		$forms  = CRM_Lead_Sync_Engine::forms( $src );
		$f      = CRM_Lead_Sync_Engine::form( $src, $fid );
		$fields = CRM_Lead_Sync_Engine::fields( $src, $fid );
		$meta   = CRM_Lead_Sync_Host::meta( false );
		$meta   = is_array( $meta ) ? $meta : array();
		$std    = CRM_Lead_Sync_Engine::targets();
		$custom = array();
		foreach ( ( isset( $meta['customFields'] ) ? $meta['customFields'] : array() ) as $c ) {
			$custom[ 'custom:' . $c['key'] ] = $c['label'];
		}
		$pick = function ( $k ) use ( $meta ) {
			return isset( $meta[ $k ] ) ? array_column( $meta[ $k ], 'name', 'id' ) : array();
		};
		// Keep a saved choice visible even when the CRM's list hasn't loaded
		$keep = function ( array $list, $value ) {
			return '' === $value || isset( $list[ $value ] ) ? $list : $list + array( $value => $value );
		};
		echo '<p><a href="' . esc_url( self::url() ) . '">← ' . esc_html__( 'All forms', 'crm-lead-sync' ) . '</a></p><div class="fs-top"><h1>' . esc_html( isset( $forms[ $fid ] ) ? $forms[ $fid ] : $fid ) . '</h1></div>';
		$else = CRM_Lead_Sync_Host::handled_elsewhere( $src, $fid );
		if ( $else ) {
			echo '<div class="notice inline notice-info"><p>' . esc_html( $else ) . '</p></div>';
		}
		echo '<div class="fs-top" style="justify-content:flex-start"><span>' . esc_html( CRM_Lead_Sync_Sources::all()[ $src ] ) . '</span>';
		self::button( 'fields', __( 'Sync fields from CRM', 'crm-lead-sync' ), array( 'source' => $src, 'form' => $fid ) );
		echo '</div><form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '">';
		wp_nonce_field( 'crm_lead_sync_form' );
		foreach ( array( 'action' => 'crm_lead_sync_form', 'source' => $src, 'form' => $fid ) as $k => $v ) {
			echo '<input type="hidden" name="' . esc_attr( $k ) . '" value="' . esc_attr( $v ) . '">';
		}
		echo '<div class="fs-box"><label><input type="checkbox" name="on" value="1"' . checked( (bool) $f['on'], true, false ) . '> <strong>' . esc_html__( 'Send this form’s entries to the CRM', 'crm-lead-sync' ) . '</strong></label></div>';

		echo '<div class="fs-box"><h2>' . esc_html__( 'Fields', 'crm-lead-sync' ) . '</h2><p class="description">' . esc_html__( '“Automatic” works for most forms. Change a row only if its answer should go somewhere else.', 'crm-lead-sync' ) . '</p>';
		if ( $fields ) {
			echo '<table class="fs-map"><thead><tr><th>' . esc_html__( 'Form field', 'crm-lead-sync' ) . '</th><th>' . esc_html__( 'Goes to', 'crm-lead-sync' ) . '</th></tr></thead><tbody>';
			$i    = 0;
			$used = array_flip( array_filter( $f['map'] ) );
			foreach ( $fields as $key => $x ) {
				$g    = CRM_Lead_Sync_Engine::guess( $x[0], $x[1] );
				$g    = '' !== $g && ! isset( $used[ $g ] ) ? $g : '';
				$val  = isset( $f['map'][ $key ] ) ? $f['map'][ $key ] : '';
				if ( '' !== $g && '' === $val ) {
					$used[ $g ] = 1;
				}
				/* translators: %s: CRM field name */
				$auto = sprintf( __( 'Automatic (%s)', 'crm-lead-sync' ), '' !== $g ? $std[ $g ] : __( 'under its own label', 'crm-lead-sync' ) );
				$opts = array( '' => $auto, 'label' => __( 'Under its own label', 'crm-lead-sync' ), 'none' => __( 'Don’t send', 'crm-lead-sync' ), __( 'Lead', 'crm-lead-sync' ) => $std );
				$mine = $custom;
				if ( 0 === strpos( $val, 'custom:' ) && ! isset( $mine[ $val ] ) ) {
					$mine[ $val ] = substr( $val, 7 );
				}
				if ( $mine ) {
					$opts[ __( 'CRM custom fields', 'crm-lead-sync' ) ] = $mine;
				}
				$opts[ __( 'Tracking (from a hidden field)', 'crm-lead-sync' ) ] = CRM_Lead_Sync_Engine::tracking_targets();
				echo '<tr><td>' . esc_html( $x[0] ) . '<input type="hidden" name="fk[' . (int) $i . ']" value="' . esc_attr( $key ) . '"></td><td>';
				self::select( 'ft[' . $i . ']', $opts, $val, $x[0] );
				echo '</td></tr>';
				$i++;
			}
			echo '</tbody></table>';
		} else {
			echo '<p>' . esc_html__( 'This form’s fields can’t be listed yet. Submit it once and they will show here. Until then its answers are matched automatically.', 'crm-lead-sync' ) . '</p>';
		}
		echo '<p><label><input type="checkbox" name="others" value="1"' . checked( (bool) $f['others'], true, false ) . '> ' . esc_html__( 'Also send answers without a CRM field, under their own label', 'crm-lead-sync' ) . '</label></p></div>';

		echo '<div class="fs-box"><h2>' . esc_html__( 'In the CRM', 'crm-lead-sync' ) . '</h2><p class="description">' . esc_html__( 'All optional.', 'crm-lead-sync' ) . '</p><div class="fs-row"><label><span>' . esc_html__( 'Starting stage', 'crm-lead-sync' ) . '</span>';
		self::select( 'stage', array( '' => __( 'The CRM’s first stage', 'crm-lead-sync' ) ) + $keep( $pick( 'stages' ), $f['stage'] ), $f['stage'] );
		echo '</label><label><span>' . esc_html__( 'Give leads to', 'crm-lead-sync' ) . '</span>';
		self::select( 'owner', array( '' => __( 'The CRM’s own rules', 'crm-lead-sync' ) ) + $keep( $pick( 'team' ), $f['owner'] ), $f['owner'] );
		echo '</label></div><div class="fs-row" style="margin-top:12px"><label><span>' . esc_html__( 'Tags', 'crm-lead-sync' ) . '</span><input type="text" name="tags" value="' . esc_attr( $f['tags'] ) . '" placeholder="' . esc_attr__( 'website, brochure', 'crm-lead-sync' ) . '"></label><label><span>' . esc_html__( 'Form name shown on the lead', 'crm-lead-sync' ) . '</span><input type="text" name="name" value="' . esc_attr( $f['name'] ) . '" placeholder="' . esc_attr( isset( $forms[ $fid ] ) ? $forms[ $fid ] : '' ) . '"></label></div></div>';

		echo '<div class="fs-box"><h2>' . esc_html__( 'Only send when', 'crm-lead-sync' ) . '</h2><p class="description">' . esc_html__( 'Leave on “Always” to send every entry.', 'crm-lead-sync' ) . '</p><div class="fs-row"><label><span>' . esc_html__( 'Field', 'crm-lead-sync' ) . '</span>';
		$names = array();
		foreach ( $fields as $key => $x ) {
			$names[ $key ] = $x[0];
		}
		self::select( 'cond_field', array( '' => __( 'Always', 'crm-lead-sync' ) ) + $keep( $names, $f['cond']['field'] ), $f['cond']['field'] );
		echo '</label><label><span>' . esc_html__( 'Rule', 'crm-lead-sync' ) . '</span>';
		self::select( 'cond_op', array( 'is' => __( 'is', 'crm-lead-sync' ), 'not' => __( 'is not', 'crm-lead-sync' ), 'contains' => __( 'contains', 'crm-lead-sync' ), 'filled' => __( 'is filled in', 'crm-lead-sync' ) ), $f['cond']['op'] );
		echo '</label><label><span>' . esc_html__( 'Value', 'crm-lead-sync' ) . '</span><input type="text" name="cond_value" value="' . esc_attr( $f['cond']['value'] ) . '"></label></div></div>';
		echo '<p><button type="submit" class="button button-primary">' . esc_html__( 'Save', 'crm-lead-sync' ) . '</button></p></form>';
	}

	private static function log() {
		global $wpdb;
		$t = CRM_Lead_Sync_Engine::table();
		// phpcs:disable WordPress.Security.NonceVerification
		$status = isset( $_GET['status'] ) && in_array( $_GET['status'], array( 'sent', 'pending', 'failed' ), true ) ? sanitize_key( $_GET['status'] ) : '';
		$page   = isset( $_GET['paged'] ) ? max( 1, absint( $_GET['paged'] ) ) : 1;
		// phpcs:enable
		$per    = 30;
		$labels = array( 'sent' => __( 'In CRM', 'crm-lead-sync' ), 'pending' => __( 'Waiting to send', 'crm-lead-sync' ), 'failed' => __( 'Not sent', 'crm-lead-sync' ) );
		$total  = array( 'sent' => 0, 'pending' => 0, 'failed' => 0 );
		foreach ( CRM_Lead_Sync_Engine::counts() as $c ) {
			foreach ( $c as $k => $n ) {
				$total[ $k ] = ( isset( $total[ $k ] ) ? $total[ $k ] : 0 ) + $n;
			}
		}
		$where = $status ? $wpdb->prepare( 'WHERE status = %s', $status ) : '';
		$rows  = $wpdb->get_results( "SELECT * FROM {$t} {$where} ORDER BY id DESC LIMIT " . (int) $per . ' OFFSET ' . (int) ( ( $page - 1 ) * $per ), ARRAY_A ); // phpcs:ignore
		$n     = $status ? $total[ $status ] : array_sum( $total );
		echo '<p><a href="' . esc_url( self::url() ) . '">← ' . esc_html__( 'All forms', 'crm-lead-sync' ) . '</a></p><div class="fs-top"><div><h1>' . esc_html__( 'Delivery log', 'crm-lead-sync' ) . '</h1><p>' . esc_html__( 'Entries that can’t reach the CRM are tried again automatically, 8 times over about 20 hours. Delivered ones are kept here for 30 days.', 'crm-lead-sync' ) . '</p></div></div><p>';
		foreach ( array( '' => __( 'All', 'crm-lead-sync' ) ) + $labels as $k => $l ) {
			echo '<a class="button' . ( $status === $k ? ' button-primary' : '' ) . '" href="' . esc_url( self::url( array_filter( array( 'view' => 'log', 'status' => $k ) ) ) ) . '">' . esc_html( $l . ' (' . ( $k ? $total[ $k ] : array_sum( $total ) ) . ')' ) . '</a> ';
		}
		echo '</p>';
		if ( ! $rows ) {
			echo '<div class="fs-box"><p>' . esc_html__( 'Nothing here yet. Turn a form on and submit it once.', 'crm-lead-sync' ) . '</p></div>';
			return;
		}
		echo '<div class="fs-wide"><table class="widefat striped fs-t"><thead><tr><th>' . esc_html__( 'When', 'crm-lead-sync' ) . '</th><th>' . esc_html__( 'Who', 'crm-lead-sync' ) . '</th><th>' . esc_html__( 'Form', 'crm-lead-sync' ) . '</th><th>' . esc_html__( 'Source', 'crm-lead-sync' ) . '</th><th>' . esc_html__( 'Status', 'crm-lead-sync' ) . '</th><th></th></tr></thead><tbody>';
		$all = CRM_Lead_Sync_Sources::all();
		foreach ( $rows as $r ) {
			$p   = (array) json_decode( $r['payload'], true );
			$g   = function ( $k ) use ( $p ) {
				return isset( $p[ $k ] ) && is_scalar( $p[ $k ] ) ? (string) $p[ $k ] : '';
			};
			$who = $g( 'name' ) ? $g( 'name' ) : trim( $g( 'first_name' ) . ' ' . $g( 'last_name' ) );
			$utm = implode( ' / ', array_filter( array( $g( 'utm_source' ), $g( 'utm_medium' ), $g( 'utm_campaign' ) ) ) );
			echo '<tr><td>' . esc_html( get_date_from_gmt( $r['created_at'], get_option( 'date_format' ) . ' ' . get_option( 'time_format' ) ) ) . '</td>';
			echo '<td><strong>' . esc_html( $who ? $who : '—' ) . '</strong><br>' . esc_html( implode( ' · ', array_filter( array( $g( 'phone' ), $g( 'email' ) ) ) ) ) . '</td>';
			echo '<td>' . esc_html( $r['form_title'] ) . '<br><span class="fs-off">' . esc_html( isset( $all[ $r['source'] ] ) ? $all[ $r['source'] ] : $r['source'] ) . '</span></td><td>' . esc_html( $utm ? $utm : '—' ) . '</td>';
			echo '<td><span class="' . esc_attr( array( 'sent' => 'fs-on', 'failed' => 'fs-bad' )[ $r['status'] ] ?? 'fs-off' ) . '">' . esc_html( isset( $labels[ $r['status'] ] ) ? $labels[ $r['status'] ] : $r['status'] ) . '</span>' . ( $r['error'] ? '<br>' . esc_html( $r['error'] ) : '' ) . '</td><td style="text-align:right;white-space:nowrap">';
			self::button( 'resend', 'sent' === $r['status'] ? __( 'Send again', 'crm-lead-sync' ) : __( 'Send now', 'crm-lead-sync' ), array( 'id' => $r['id'] ), 'button', 'sent' === $r['status'] ? __( 'This one is already in the CRM. Send it again?', 'crm-lead-sync' ) : '' );
			self::button( 'delete', __( 'Delete', 'crm-lead-sync' ), array( 'id' => $r['id'] ), 'button', __( 'Delete this from the log? A lead already in the CRM stays there.', 'crm-lead-sync' ) );
			echo '</td></tr>';
		}
		echo '</tbody></table></div>';
		if ( $n > $per ) {
			echo '<p>' . wp_kses_post( paginate_links( array( 'base' => self::url( array_filter( array( 'view' => 'log', 'status' => $status ) ) ) . '&paged=%#%', 'format' => '', 'current' => $page, 'total' => (int) ceil( $n / $per ) ) ) ) . '</p>';
		}
	}
}
