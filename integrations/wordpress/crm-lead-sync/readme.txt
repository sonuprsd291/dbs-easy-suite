=== CRM Lead Sync for Gravity Forms ===
Requires at least: 6.0
Requires PHP: 7.4
Stable tag: 1.1.2
License: GPLv2 or later

Send Gravity Forms entries to your CRM with field mapping and full ad tracking.

== Description ==

* Map any form field to CRM fields: name, first/last name, email, phone, company, message, deal value, city, state, PIN/ZIP, country.
* Map to the CRM's own custom lead fields (e.g. "Website or Instagram link"), add ad-hoc fields, or send every field automatically by label.
* Captures UTM source, medium, campaign, term, content, campaign ID, ad group, ad, gclid, gbraid, wbraid, fbclid, fbc, fbp, landing page, IP and user agent. No hidden fields needed.
* Optional conditional logic per feed.
* Entry notes show whether each entry reached the CRM, plus a "Send to CRM again" button.
* Loads the CRM tracking script site-wide so visitors are attributed across pages for 90 days.

== Installation ==

1. Plugins → Add New → Upload Plugin → choose crm-lead-sync.zip → Install → Activate.
2. Forms → Settings → CRM Lead Sync: enter the CRM URL and API key (CRM → Settings → Website lead tracking). Save. It should say "Connected".
3. Open a form → Settings → CRM Lead Sync → Add New: map your fields and save.
4. Submit a test entry. The entry's notes show "Sent to CRM", and the lead appears in the CRM pipeline.

Remove any older "Code Snippets" CRM snippet and don't use crm-track.js with data-capture="all" on the same forms, or leads arrive twice.

== Developer ==

Filter the payload:

    add_filter( 'crm_lead_sync_payload', function ( $payload, $feed, $entry, $form ) {
        $payload['value'] = 50000;
        return $payload;
    }, 10, 4 );

== Changelog ==

= 1.1.2 =
* Captures the Google Analytics client and session IDs, so the CRM can report qualified and converted leads to GA4.

= 1.1.1 =
* "Sync fields from CRM" button on the settings page and in each feed.
* Fix: custom fields didn't appear after upgrading from 1.0.x until an old cache expired.

= 1.1.1 =
* Map form fields to the CRM's custom lead fields.

= 1.1.1 =
* Connection status updates immediately after saving settings.

= 1.0.0 =
* First release.
