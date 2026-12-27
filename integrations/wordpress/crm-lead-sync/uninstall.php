<?php
/** Deleting the plugin removes its settings and delivery log. Leads in the CRM and entries in the form plugins stay. */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

require_once __DIR__ . '/includes/class-form-sync-engine.php';
CRM_Lead_Sync_Engine::uninstall();
delete_option( 'crm_lead_sync_connection' );
delete_option( 'crm_lead_sync_meta' );
delete_option( 'crm_lead_sync_last_sync' );
