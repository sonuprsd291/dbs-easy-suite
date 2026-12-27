=== CRM Lead Sync ===
Requires at least: 6.0
Requires PHP: 7.4
Stable tag: 2.0.0
License: GPLv2 or later

Send entries from the form plugins you already use to your CRM, with field mapping and full ad tracking.

== Description ==

Works with Contact Form 7, WPForms, Elementor Pro Forms, Gravity Forms, Ninja Forms, Fluent Forms, Formidable Forms, Forminator, Everest Forms, SureForms and the Divi contact form.

* Turn a form on with one click; name, email, phone, company, message and address fields are matched for you.
* Choose the starting stage, the teammate and tags per form.
* Delivery log: if the CRM can't be reached, entries are kept and sent again automatically (not for Gravity Forms, whose entries have a "Send to CRM again" button).
* Map any form field to CRM fields: name, first/last name, email, phone, company, message, deal value, city, state, PIN/ZIP, country.
* Map to the CRM's own custom lead fields (e.g. "Website or Instagram link"), add ad-hoc fields, or send every field automatically by label.
* Captures UTM source, medium, campaign, term, content, campaign ID, ad group, ad, gclid, gbraid, wbraid, fbclid, fbc, fbp, landing page, IP and user agent. No hidden fields needed.
* Send only entries that match a condition.
* Gravity Forms: entry notes show whether each entry reached the CRM, plus a "Send to CRM again" button.
* Loads the CRM tracking script site-wide so visitors are attributed across pages for 90 days.

== Installation ==

1. Plugins → Add New → Upload Plugin → choose crm-lead-sync.zip → Install → Activate.
2. CRM Lead Sync → Settings: enter the CRM URL and API key (CRM → Settings → Website & tracking). Save. It should say "Connected".
3. CRM Lead Sync → Forms: turn on the forms to send. "Set up fields" changes where answers go. For Gravity Forms, open the form → Settings → CRM Lead Sync → Add New.
4. Submit a test entry. It shows in the Delivery log (Gravity Forms: in the entry's notes) and in the CRM pipeline.

Elementor popups and Divi 5 forms may not be listed until they have been submitted once.

Remove any older "Code Snippets" CRM snippet and don't use crm-track.js with data-capture="all" on the same forms, or leads arrive twice.

== Developer ==

Filter the payload (Gravity Forms):

    add_filter( 'crm_lead_sync_payload', function ( $payload, $feed, $entry, $form ) {
        $payload['value'] = 50000;
        return $payload;
    }, 10, 4 );

For the other form plugins:

    add_filter( 'crm_lead_sync_form_payload', function ( $payload, $source, $form_id, $fields ) {
        return $payload; // return an empty array to not send this entry
    }, 10, 4 );

Other filters: crm_lead_sync_client_ip (sites behind a proxy), crm_lead_sync_keep_days (delivered entries in the log, default 30).

== Changelog ==

= 2.0.0 =
* Works with Contact Form 7, WPForms, Elementor Pro, Ninja Forms, Fluent Forms, Formidable, Forminator, Everest Forms, SureForms and Divi. Gravity Forms is no longer required; existing feeds and settings keep working.
* Own menu with the forms on the site, settings and a delivery log with automatic retry.
* Starting stage, owner and tags per form (not Gravity Forms).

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
