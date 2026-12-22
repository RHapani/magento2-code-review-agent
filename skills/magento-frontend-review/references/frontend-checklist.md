# Frontend checklist: verifying FE-LAYOUT-001 … FE-EMAIL-004

Load this for a `frontend` review. The evidence lists all 57 checks with their rule hits. Rule hits are candidates only, so confirm each one in the code and look for what no rule flags. "AI-guided" checks have no static rule: decide them by reading the code.

Review each file against its own stack: FE-JS and FE-CSS (RequireJS, Knockout, LESS) apply to Luma-based themes and Hyvä Luma-fallback routes only; FE-HYVA applies to Hyvä only. Never apply RequireJS/Knockout rules to Hyvä code, and never call a JS dependency unused because one file does not reference it.

## FE-LAYOUT: Layout XML

| ID | Check | Rules |
|----|-------|-------|
| FE-LAYOUT-001 | Extend layouts (same handle file name in module/theme); don't override whole core layout files (override/base) unless unavoidable | `LAYOUT.OVERRIDE_BASE` |
| FE-LAYOUT-002 | Use referenceBlock/referenceContainer; remove with remove="true" (or display="false" when other code depends on the block) | `LAYOUT.ACTION_METHOD`, `LAYOUT.OVERRIDE_BASE` |
| FE-LAYOUT-003 | Block/container names namespaced (vendor.module.something) and unique | `LAYOUT.NAME_NOT_NAMESPACED`, `LAYOUT.DUPLICATE_NAME`, `LAYOUT.BLOCK_NO_NAME` |
| FE-LAYOUT-004 | ViewModels passed via <argument name="view_model" xsi:type="object"> | `TPL.HELPER_CALL`, `MAGENTO.BLOCK.BUSINESS_LOGIC` |
| FE-LAYOUT-005 | No cacheable="false" on shared handles (see PERF-CACHE-001) | `LAYOUT.CACHEABLE_FALSE` |
| FE-LAYOUT-006 | Correct handle chosen (default only for truly global elements; page-specific handles otherwise) | `LAYOUT.DEFAULT_HANDLE_PAGE_BLOCK`, `LAYOUT.HEAD_SCRIPT` |
| FE-LAYOUT-007 | before/after positioning used instead of moving many blocks | `LAYOUT.MANY_MOVES` |
| FE-LAYOUT-008 | Assets added via <head><css/><script/> only when global; page-specific JS via x-magento-init | `LAYOUT.HEAD_SCRIPT`, `LAYOUT.REMOTE_ASSET`, `RJS.GLOBAL_DEPS` |
| FE-LAYOUT-009 | Layout XML valid against XSD; ifconfig used for config-dependent blocks | `XML.XSD_INVALID`, `XML.SCHEMA_LOCATION`, `LAYOUT.TEMPLATE_NOT_FOUND` |
| FE-LAYOUT-010 | UI component XML: efficient data providers, correct dataScope, aclResource on listings, escaping for HTML columns | `UI.ACL_MISSING`, `UI.GRID_HTML_CELL`, `UI.JS_COMPONENT_NOT_FOUND` |

## FE-TPL: PHTML templates

| ID | Check | Rules |
|----|-------|-------|
| FE-TPL-001 | $escaper used for all output (see SEC-XSS-001); $block->escape* not used in new code | `TPL.XSS.UNESCAPED_OUTPUT`, `TPL.XSS.WRONG_CONTEXT`, `TPL.DEPRECATED_BLOCK_ESCAPE` |
| FE-TPL-002 | Docblock at top declaring @var $block, @var $escaper, @var $viewModel types | `TPL.MISSING_VAR_DOCBLOCK` |
| FE-TPL-003 | No ObjectManager, business logic, DB/collection loading or $this->helper() in new templates | `MAGENTO.PHP.OBJECT_MANAGER`, `TPL.BUSINESS_LOGIC`, `TPL.HELPER_CALL` |
| FE-TPL-004 | Translations with __(); escaped: $escaper->escapeHtml(__('Text')) | `TPL.LITERAL_NOT_TRANSLATED`, `TPL.XSS.UNESCAPED_OUTPUT` |
| FE-TPL-005 | No inline <script> without type="text/x-magento-init" or SecureHtmlRenderer (CSP) | `TPL.CSP.INLINE_SCRIPT`, `TPL.INLINE_REQUIRE` |
| FE-TPL-006 | No inline style="" / on*="" handlers where CSP strict mode is targeted | `TPL.CSP.INLINE_HANDLER`, `TPL.CSP.INLINE_STYLE` |
| FE-TPL-007 | Short echo <?= ?> for output; alternative syntax (if: endif;) for control structures; no <?php echo | `TPL.PHP_ECHO`, `TPL.CONTROL_BRACES` |
| FE-TPL-008 | Template path follows Vendor_Module::path/file.phtml; overridden core templates minimal and documented | `LAYOUT.TEMPLATE_NO_MODULE`, `THEME.CORE_TEMPLATE_OVERRIDE`, `THEME.IDENTICAL_OVERRIDE` |
| FE-TPL-009 | URLs built with $block->getUrl() / $escaper->escapeUrl(); asset URLs with $block->getViewFileUrl() | `TPL.HARDCODED_URL`, `TPL.XSS.WRONG_CONTEXT` |
| FE-TPL-010 | Form key included in POST forms | `TPL.FORM_KEY` |
| FE-TPL-011 | Child output via getChildHtml('name') rather than hardcoded markup duplication | AI-guided |

## FE-JS: JavaScript (Luma / RequireJS / Knockout / UI components)

| ID | Check | Rules |
|----|-------|-------|
| FE-JS-001 | AMD modules with define([...], function (...) { 'use strict'; ... }); no globals, no window.x leakage | `JS.NO_AMD`, `JS.USE_STRICT`, `JS.GLOBAL_VARIABLE` |
| FE-JS-002 | Extend core JS with mixins (config.mixins) or widget extension, not map replacing the whole file unless required | `RJS.MAP_OVERRIDE`, `RJS.MAP_CONFLICT` |
| FE-JS-003 | Initialization via x-magento-init / data-mage-init, not inline require([...]) in templates | `TPL.INLINE_REQUIRE` |
| FE-JS-004 | jQuery widgets via $.widget('vendor.name', ...); UI components extend uiComponent/uiElement; Knockout templates in web/template/*.html | `JS.REQUIREJS.SYNC_REQUIRE` |
| FE-JS-005 | Translations with $t('...') from mage/translate | `JS.UNTRANSLATED` |
| FE-JS-006 | URLs via mage/url url.build(); no hardcoded base URLs or store codes | `JS.HARDCODED_URL`, `TPL.HARDCODED_URL` |
| FE-JS-007 | AJAX POST includes form_key; handles errors with user-friendly messages; no async: false | `JS.AJAX_NO_FORM_KEY`, `JS.AJAX_NO_ERROR_HANDLER`, `JS.SYNC_AJAX`, `JS.EMPTY_CATCH` |
| FE-JS-008 | Customer data via Magento_Customer/js/customer-data; no forced reload on every page; sections listed precisely in sections.xml | `JS.CUSTOMER_DATA_RELOAD`, `SECTIONS.INVALIDATE_ALL` |
| FE-JS-009 | No console.log/debugger; ESLint (Magento config) clean | `JS.DEBUG` |
| FE-JS-010 | No DOM XSS sinks with untrusted data (SEC-XSS-005) | `JS.DOM_XSS`, `JS.JQUERY_HTML`, `TPL.DOM_XSS` |
| FE-JS-011 | Event listeners namespaced and removed when components are destroyed; no memory leaks on long-lived pages (checkout) | `JS.LISTENER_LEAK`, `JS.EVENT_NOT_NAMESPACED` |
| FE-JS-012 | Checkout customizations through layout processors / checkout_index_index.xml / mixins; no full overrides of checkout components; works for guest and logged-in | `RJS.MAP_OVERRIDE` |
| FE-JS-013 | Modern syntax only if build/browser targets support it (Luma ships untranspiled) | `JS.MODERN_SYNTAX` |
| FE-JS-014 | No $(document).ready race issues; rely on RequireJS dependency loading (domReady!) | `JS.DOCUMENT_READY` |

## FE-CSS: LESS / CSS

| ID | Check | Rules |
|----|-------|-------|
| FE-CSS-001 | Module styles in view/{area}/web/css/source/_module.less; theme extensions in _extend.less; no editing parent theme files | `CSS.THEME_MODULE_OVERRIDE` |
| FE-CSS-002 | Magento UI library variables and mixins (@color-*, .lib-*), not hardcoded values everywhere | `CSS.HARDCODED_COLOR` |
| FE-CSS-003 | Responsive via .media-width() mixins; mobile-first | `CSS.RAW_MEDIA_QUERY` |
| FE-CSS-004 | No !important except to beat third-party inline styles (justified) | `CSS.IMPORTANT` |
| FE-CSS-005 | Selectors shallow and namespaced to the module (no global div, .button restyling) | `CSS.GLOBAL_ELEMENT_SELECTOR`, `CSS.UNIVERSAL_SELECTOR`, `CSS.ID_SELECTOR`, `CSS.DEEP_NESTING` |
| FE-CSS-006 | No unused CSS; no duplicate declarations | `CSS.DUPLICATE_SELECTOR`, `CSS.EMPTY_RULE`, `CSS.DUPLICATE_VARIABLE` |
| FE-CSS-007 | RTL support considered (Arabic/Hebrew stores): logical properties or direction-aware mixins | AI-guided |

## FE-HYVA: Hyvä themes

| ID | Check | Rules |
|----|-------|-------|
| FE-HYVA-001 | No RequireJS, jQuery, Knockout in Hyvä templates; compatibility modules for Luma-only extensions | `JS.HYVA.REQUIREJS`, `TPL.HYVA.REQUIREJS`, `CSS.HYVA_LESS` |
| FE-HYVA-002 | Alpine.js components small; data from ViewModels; CSP-compatible Alpine when CSP strict mode is on | `TPL.ALPINE.INLINE_DATA`, `TPL.ALPINE.CSP_EXPRESSION`, `TPL.ALPINE.GLOBAL_LISTENER` |
| FE-HYVA-003 | Tailwind classes; module templates included in Tailwind compilation; no custom CSS duplicating utilities | `CSS.HYVA_LESS` |
| FE-HYVA-004 | $escaper still mandatory; $hyvaCsp->registerInlineScript() after inline scripts in CSP mode | `TPL.XSS.UNESCAPED_OUTPUT`, `TPL.CSP.INLINE_SCRIPT` |
| FE-HYVA-005 | Private data via Hyvä private-content-loaded event / sections, not server-side on cacheable pages | `MAGENTO.CACHE.SESSION_IN_BLOCK` |

## FE-A11Y: Accessibility

| ID | Check | Rules |
|----|-------|-------|
| FE-A11Y-001 | Images have meaningful alt (empty alt="" for decorative) | `TPL.IMG.ALT` |
| FE-A11Y-002 | Form inputs have associated <label>; errors announced (aria-live / role="alert") | `TPL.A11Y.INPUT_LABEL` |
| FE-A11Y-003 | Interactive elements are buttons/links (not clickable divs); keyboard operable; visible focus | `TPL.A11Y.CLICKABLE_DIV` |
| FE-A11Y-004 | ARIA attributes correct (aria-expanded, aria-controls on toggles/modals); modals trap focus and close on Esc | AI-guided |
| FE-A11Y-005 | Colour contrast meets WCAG 2.1 AA | AI-guided |
| FE-A11Y-006 | Headings hierarchical; landmarks present | AI-guided |

## FE-EMAIL: Email templates

| ID | Check | Rules |
|----|-------|-------|
| FE-EMAIL-001 | Registered in email_templates.xml; subject in <!--@subject {{trans "..."}} @--> | `EMAIL.NO_SUBJECT` |
| FE-EMAIL-002 | Variables declared in @vars; {{trans}} for text; no raw user input | `EMAIL.NO_VARS`, `EMAIL.RAW_VAR` |
| FE-EMAIL-003 | Inline CSS via {{inlinecss}} / {{css}}; tested in major mail clients | `EMAIL.NO_HEADER_FOOTER` |
| FE-EMAIL-004 | Sent via TransportBuilder with proper store emulation and sender identity config | `MAGENTO.SEC.NATIVE_MAIL`, `MAGENTO.EMAIL.NO_STORE_OPTION`, `MAGENTO.EMAIL.HARDCODED_SENDER` |

## Facts behind the checks

- Declarative initialisation with `data-mage-init` or `<script type="text/x-magento-init">` is recommended; Adobe advises against inline JavaScript and imperative `require()` blocks (Adobe: JavaScript init).
- Mixins are declared under `config.mixins` in `requirejs-config.js` and return the changed target; a `map` replaces the file for every caller (Adobe: JavaScript mixins).
- Hyvä receives private (customer) data through the `private-content-loaded` event, e.g. `@private-content-loaded.window="..."` on an Alpine component (Hyvä: working with sectionData).
- A module with Hyvä templates is added to Tailwind compilation by an observer on `hyva_config_generate_before` that adds its path to `extensions[].src` in `app/etc/hyva-themes.json`; compatibility modules registered through `CompatModuleRegistry` are included automatically (Hyvä: registering a module for Tailwind compilation).
- In Hyvä CSP mode, Alpine attributes may only read properties or reference methods, `x-model` is not supported, and `$hyvaCsp->registerInlineScript()` follows each inline script (Hyvä: CSP compatibility; see `hyva-alpine.md`).
- Email templates list their variables in a `<!--@vars @-->` comment; the header template applies the theme's email CSS with `{{css file="css/email.css"}}` and `{{inlinecss file="css/email-inline.css"}}`, included through `{{template config_path="design/email/header_template"}}` (Adobe: email templates). Core file templates start with `<!--@subject {{trans "..."}} @-->` (Magento source, e.g. `Magento_Sales::email/order_new.html`).
- `{{var}}` and `{{trans}}` output in email templates is escaped unless `|raw` is added (Magento source: `Email\Model\Template\Filter`).

## Sources (checked 2026-12-22)

- https://developer.adobe.com/commerce/frontend-core/javascript/init
- https://developer.adobe.com/commerce/frontend-core/javascript/mixins
- https://developer.adobe.com/commerce/frontend-core/guide/templates/email
- https://docs.hyva.io/hyva-themes/writing-code/working-with-sectiondata.html
- https://docs.hyva.io/hyva-themes/working-with-tailwindcss/registering-a-module-for-tailwind-compilation.html
- https://docs.hyva.io/hyva-themes/writing-code/csp/csp-compatibility.html
- https://github.com/magento/magento2/blob/2.4-develop/app/code/Magento/Sales/view/frontend/email/order_new.html
- https://github.com/magento/magento2/blob/2.4-develop/app/code/Magento/Email/Model/Template/Filter.php
