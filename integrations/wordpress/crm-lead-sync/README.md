# CRM Lead Sync for Gravity Forms

WordPress add-on that sends Gravity Forms entries to the CRM with field mapping and full ad tracking.

**Download:** [`integrations/wordpress/crm-lead-sync.zip`](../crm-lead-sync.zip) (on GitHub, open it and click **Download raw file**), or from the CRM under **Settings → Website lead tracking → WordPress / Gravity Forms**.

## Requirements

- WordPress 6.0+, PHP 7.4+
- Gravity Forms 2.5+
- A running CRM with an API key (CRM → Settings → Website lead tracking)

## Install

1. WordPress → **Plugins → Add New → Upload Plugin** → choose `crm-lead-sync.zip` → **Install** → **Activate**.
   To update, upload the new zip and choose **Replace current with uploaded**. Settings and feeds are kept.
2. **Forms → Settings → CRM Lead Sync**: enter the **CRM URL** and **API key**, then **Save**. It should show **Connected to …**.
3. Open a form → **Settings → CRM Lead Sync → Add New**, map the fields, and **Save**.
4. Submit a test entry. The entry's notes show **Sent to CRM (lead …)**.

## Features

| Area | What it does |
|---|---|
| Contact fields | Map full / first / last name, email, phone, company, message, deal value, city, state, PIN/ZIP, country |
| CRM custom fields | Every custom field defined in the CRM appears as a mapping row; **Sync fields from CRM** pulls in new or renamed fields |
| Other fields | Map any field to a name of your choice, or send all unmapped fields by label |
| Tracking | UTM source / medium / campaign / term / content / ID, ad group, ad, gclid, gbraid, wbraid, fbclid, fbc, fbp, landing page, first touch, IP, user agent. Captured automatically from the CRM tracking script's cookies, or from the page URL as a fallback. Optional hidden-field overrides |
| Tracking script | Optionally loads `crm-track.js` on every page (on by default) |
| Conditional logic | Only send entries that match your rules |
| Delivery | Sends during submission (default) or in the background |
| Entry screen | Notes with the result, a tracking box, and a **Send to CRM again** button |
| Meta Pixel dedupe | Event ID is `gf_{entry_id}`; fire `fbq('track','Lead',{},{eventID:'gf_{entry_id}'})` in the confirmation |

## Developer

```php
// Change what's sent to the CRM
add_filter( 'crm_lead_sync_payload', function ( $payload, $feed, $entry, $form ) {
    $payload['value'] = 50000;
    return $payload;
}, 10, 4 );
```

Requests go to `POST {CRM URL}/api/leads/inbound` with header `X-CRM-Key`. `GET` on the same URL checks the key and lists the CRM's custom fields.

## Build

The zip is built automatically by `npm run dev` / `npm run build` (`scripts/build-wp-plugin.mjs`), or manually with `node scripts/build-wp-plugin.mjs`. It writes `public/downloads/crm-lead-sync.zip` (served by the CRM) and `integrations/wordpress/crm-lead-sync.zip` (committed). Bump the version in `crm-lead-sync.php` (header and `CRM_LEAD_SYNC_VERSION`) and `readme.txt` before rebuilding.

## Changelog

- **1.1.1**: **Sync fields from CRM** button (settings page and feed); fix for custom fields not appearing after upgrading from 1.0.x.
- **1.1.0**: Map form fields to the CRM's custom lead fields.
- **1.0.1**: Connection status updates immediately after saving settings.
- **1.0.0**: First release.
