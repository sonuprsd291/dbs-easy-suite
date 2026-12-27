<?php
/**
 * Plugin Name:       CRM Lead Sync
 * Description:       Sends entries from Contact Form 7, WPForms, Elementor Pro, Gravity Forms, Ninja Forms, Fluent Forms, Formidable, Forminator, Everest Forms, SureForms and Divi to your CRM, with ad tracking (UTM, gclid, fbclid, fbc, fbp and more), field mapping and automatic retry.
 * Version:           2.0.0
 * Requires at least: 6.0
 * Requires PHP:      7.4
 * Author:            Marketing with DBS
 * License:           GPL-2.0-or-later
 * Text Domain:       crm-lead-sync
 */

defined( 'ABSPATH' ) || exit;

define( 'CRM_LEAD_SYNC_VERSION', '2.0.0' );
define( 'CRM_LEAD_SYNC_FILE', __FILE__ );
define( 'CRM_LEAD_SYNC_DIR', plugin_dir_path( __FILE__ ) );

require_once CRM_LEAD_SYNC_DIR . 'includes/class-form-sync-sources.php';
require_once CRM_LEAD_SYNC_DIR . 'includes/class-form-sync-engine.php';
require_once CRM_LEAD_SYNC_DIR . 'includes/class-form-sync-admin.php';
require_once CRM_LEAD_SYNC_DIR . 'includes/class-crm-lead-sync-host.php';

// Gravity Forms: its own add-on, with a feed per form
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

add_action( 'plugins_loaded', function () {
	CRM_Lead_Sync_Host::init();
	CRM_Lead_Sync_Engine::init();
	CRM_Lead_Sync_Screens::init();
} );
register_activation_hook( __FILE__, array( 'CRM_Lead_Sync_Engine', 'install' ) );
register_deactivation_hook( __FILE__, array( 'CRM_Lead_Sync_Engine', 'unschedule' ) );

/** Shortcut to the add-on instance. */
function crm_lead_sync() {
	return class_exists( 'CRM_Lead_Sync_AddOn' ) ? CRM_Lead_Sync_AddOn::get_instance() : null;
}
