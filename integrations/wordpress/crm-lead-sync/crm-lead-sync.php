<?php
/**
 * Plugin Name:       CRM Lead Sync for Gravity Forms
 * Description:       Sends Gravity Forms entries to your CRM with full ad tracking (UTM, ad group, ad, gclid, gbraid, wbraid, fbclid, fbc, fbp, IP, user agent) and per-form field mapping.
 * Version:           1.1.1
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Marketing with DBS
 * License:           GPL-2.0-or-later
 * Text Domain:       crm-lead-sync
 */

defined( 'ABSPATH' ) || exit;

define( 'CRM_LEAD_SYNC_VERSION', '1.1.1' );
define( 'CRM_LEAD_SYNC_FILE', __FILE__ );
define( 'CRM_LEAD_SYNC_DIR', plugin_dir_path( __FILE__ ) );

add_action( 'gform_loaded', array( 'CRM_Lead_Sync_Bootstrap', 'load' ), 5 );

class CRM_Lead_Sync_Bootstrap {
	public static function load() {
		if ( ! method_exists( 'GFForms', 'include_feed_addon_framework' ) ) {
			return;
		}
		GFForms::include_feed_addon_framework();
		require_once CRM_LEAD_SYNC_DIR . 'includes/class-crm-lead-sync-addon.php';
		GFAddOn::register( 'CRM_Lead_Sync_AddOn' );
	}
}

/** Admin notice when Gravity Forms isn't active. */
add_action( 'admin_notices', function () {
	if ( class_exists( 'GFForms' ) || ! current_user_can( 'activate_plugins' ) ) {
		return;
	}
	echo '<div class="notice notice-warning"><p><strong>CRM Lead Sync</strong> needs Gravity Forms 2.5 or later to be installed and active.</p></div>';
} );

/** Shortcut to the add-on instance. */
function crm_lead_sync() {
	return class_exists( 'CRM_Lead_Sync_AddOn' ) ? CRM_Lead_Sync_AddOn::get_instance() : null;
}
