import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeEmailTemplate, analyzeTemplate } from "../src/analyzers/templates.js";
import { analyzeJs } from "../src/analyzers/javascript.js";
import { analyzeStyles } from "../src/analyzers/styles.js";
import { analyzeXml } from "../src/analyzers/xml/magento-xml.js";
import { analyzePhp } from "../src/analyzers/php-heuristics.js";
import { FE_CHECKS, unknownFeRuleRefs } from "../src/topics/frontend/checks.js";
import { findTopic, mandatoryTopics } from "../src/topics/index.js";
import { z } from "zod";
import { reviewReportShape } from "../src/report/schema.js";
import type { FrontendStack } from "../src/analyzers/types.js";
import "../src/engine.js";

const ids = (fs: Array<{ ruleId: string }>) => fs.map(f => f.ruleId);
const has = (r: string[], id: string) => assert.ok(r.includes(id), `${id} expected in ${r.join(", ")}`);
const lacks = (r: string[], id: string) => assert.ok(!r.includes(id), `${id} not expected in ${r.join(", ")}`);
const tpl = (s: string, frontend: FrontendStack = "luma") => ids(analyzeTemplate(s, { path: "app/code/Acme/Fe/view/frontend/templates/x.phtml", kind: "phtml", frontend }));
const js = (s: string, frontend: FrontendStack = "luma", path = "app/code/Acme/Fe/view/frontend/web/js/x.js") => ids(analyzeJs(s, { path, kind: path.endsWith("requirejs-config.js") ? "requirejs-config" : "js", frontend }));
const less = (s: string, path = "app/code/Acme/Fe/view/frontend/web/css/source/_module.less", frontend: FrontendStack = "luma") => ids(analyzeStyles(s, { path, kind: "less", frontend }));
const layout = (body: string, path = "app/code/Acme/Fe/view/frontend/layout/catalog_product_view.xml") => ids(analyzeXml(`<?xml version="1.0"?>\n<page xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:framework:View/Layout/etc/page_configuration.xsd"><body>${body}</body></page>\n`, { path, kind: "xml" }).findings);
const email = (s: string) => ids(analyzeEmailTemplate(s, { path: "app/code/Acme/Fe/view/frontend/email/notice.html", kind: "email" }));

test("all 57 frontend checks with the checklist's own ids", () => {
  assert.equal(FE_CHECKS.length, 57);
  assert.deepEqual(unknownFeRuleRefs(), []);
  const groups: Record<string, number> = {};
  for (const c of FE_CHECKS) { const g = c.id.split("-")[1]; groups[g] = (groups[g] ?? 0) + 1; }
  assert.deepEqual(groups, { LAYOUT: 10, TPL: 11, JS: 14, CSS: 7, HYVA: 5, A11Y: 6, EMAIL: 4 });
  assert.ok(z.object(reviewReportShape).safeParse({ findings: [], mandatoryChecks: [{ id: "FE-A11Y-001", status: "pass" }, { id: "SEC-XSS-001", status: "pass" }] }).success);
  assert.equal(findTopic("hyva")?.id, "frontend");
  assert.equal(findTopic("a11y")?.id, "frontend");
  assert.ok(!mandatoryTopics(["phtml"]).some(t => t.id === "frontend"));
});

test("FE-LAYOUT: override files, names, default handle, moves, template prefix", () => {
  has(layout(`<referenceContainer name="content"/>`, "app/design/frontend/Acme/t/Magento_Catalog/layout/override/base/catalog_product_view.xml"), "LAYOUT.OVERRIDE_BASE");
  has(layout(`<referenceContainer name="content"><block class="Magento\\Framework\\View\\Element\\Template" name="banner" template="Acme_Fe::b.phtml"/></referenceContainer>`), "LAYOUT.NAME_NOT_NAMESPACED");
  has(layout(`<referenceContainer name="content"><block class="Magento\\Framework\\View\\Element\\Template" name="acme.fe.a" template="Acme_Fe::a.phtml"/><block class="Magento\\Framework\\View\\Element\\Template" name="acme.fe.a" template="Acme_Fe::b.phtml"/></referenceContainer>`), "LAYOUT.DUPLICATE_NAME");
  has(layout(`<referenceContainer name="content"><block class="Magento\\Framework\\View\\Element\\Template" name="acme.fe.a" template="a.phtml"/></referenceContainer>`), "LAYOUT.TEMPLATE_NO_MODULE");
  has(layout(`<referenceContainer name="content"><block class="Magento\\Framework\\View\\Element\\Template" name="acme.product.badge" template="Acme_Fe::product/badge.phtml"/></referenceContainer>`, "app/code/Acme/Fe/view/frontend/layout/default.xml"), "LAYOUT.DEFAULT_HANDLE_PAGE_BLOCK");
  has(layout(Array.from({ length: 6 }, (_, i) => `<move element="b${i}" destination="content"/>`).join("")), "LAYOUT.MANY_MOVES");
});

test("FE-TPL: docblock, helper, echo style, braces, translation, inline style/require", () => {
  has(tpl("<p><?= $escaper->escapeHtml($block->getTitle()) ?></p>"), "TPL.MISSING_VAR_DOCBLOCK");
  lacks(tpl("<?php\n/** @var \\Magento\\Framework\\View\\Element\\Template $block */\n/** @var \\Magento\\Framework\\Escaper $escaper */\n?><p><?= $escaper->escapeHtml($block->getTitle()) ?></p>"), "TPL.MISSING_VAR_DOCBLOCK");
  has(tpl("<?php $h = $this->helper(\\Magento\\Catalog\\Helper\\Output::class); ?>"), "TPL.HELPER_CALL");
  has(tpl("<?php echo $x; ?>"), "TPL.PHP_ECHO");
  has(tpl("<?php if ($a) { ?><b>x</b><?php } ?>"), "TPL.CONTROL_BRACES");
  has(tpl("<?= $escaper->escapeHtml('Add to cart now') ?>"), "TPL.LITERAL_NOT_TRANSLATED");
  lacks(tpl("<?= $escaper->escapeHtml(__('Add to cart now')) ?>"), "TPL.LITERAL_NOT_TRANSLATED");
  has(tpl('<div style="color:red">x</div>'), "TPL.CSP.INLINE_STYLE");
  has(tpl("<script>\nrequire(['jquery'], function ($) {});\n</script>"), "TPL.INLINE_REQUIRE");
  lacks(tpl("<script>\nrequire(['jquery'], function ($) {});\n</script>", "hyva"), "TPL.INLINE_REQUIRE");
});

test("FE-HYVA and FE-A11Y: Alpine CSP expressions, labels, clickable divs", () => {
  has(tpl('<div x-data="{ open: false }"><button @click="open = !open">t</button></div><script>function f(){}</script><?php $hyvaCsp->registerInlineScript() ?>', "hyva"), "TPL.ALPINE.CSP_EXPRESSION");
  lacks(tpl('<div x-data="{ open: false }"><button @click="open = !open">t</button></div>', "hyva"), "TPL.ALPINE.CSP_EXPRESSION");
  has(tpl('<input type="text" name="q">'), "TPL.A11Y.INPUT_LABEL");
  lacks(tpl('<label for="q">Search</label><input type="text" id="q" name="q">'), "TPL.A11Y.INPUT_LABEL");
  has(tpl('<div class="x" @click="toggle">t</div>', "hyva"), "TPL.A11Y.CLICKABLE_DIV");
  lacks(tpl('<div role="button" tabindex="0" @click="toggle">t</div>', "hyva"), "TPL.A11Y.CLICKABLE_DIV");
});

test("FE-JS: AMD, strict, URLs, $t, ajax, customer-data, events, modern syntax, ready, map overrides; never on Hyvä", () => {
  has(js("var x = 1; function go() {}"), "JS.NO_AMD");
  lacks(js("var x = 1; function go() {}", "hyva"), "JS.NO_AMD");
  has(js("define(['jquery'], function ($) { return {}; });"), "JS.USE_STRICT");
  lacks(js("define(['jquery'], function ($) { 'use strict'; return {}; });"), "JS.USE_STRICT");
  has(js("define([], function () { 'use strict'; var u = '/rest/default/V1/carts/mine'; });"), "JS.HARDCODED_URL");
  has(js("define([], function () { 'use strict'; alert('Something went wrong'); });"), "JS.UNTRANSLATED");
  has(js("define(['jquery'], function ($) { 'use strict'; $.ajax({ url: u, type: 'POST', data: d }); });"), "JS.AJAX_NO_ERROR_HANDLER");
  has(js("define(['jquery'], function ($) { 'use strict'; $.ajax({ url: u, type: 'POST', data: d }); });"), "JS.AJAX_NO_FORM_KEY");
  lacks(js("define(['jquery'], function ($) { 'use strict'; $.ajax({ url: u, type: 'POST', data: { form_key: k } }).fail(function () {}); });"), "JS.AJAX_NO_ERROR_HANDLER");
  has(js("define(['Magento_Customer/js/customer-data'], function (customerData) { 'use strict'; customerData.reload([], true); });"), "JS.CUSTOMER_DATA_RELOAD");
  has(js("define(['jquery'], function ($) { 'use strict'; $(document).on('click', '.x', f); });"), "JS.EVENT_NOT_NAMESPACED");
  has(js("define([], function () { 'use strict'; var n = a?.b; });"), "JS.MODERN_SYNTAX");
  has(js("define(['jquery'], function ($) { 'use strict'; $(document).ready(function () {}); });"), "JS.DOCUMENT_READY");
  has(js("var config = { map: { '*': { 'Magento_Checkout/js/view/shipping': 'Acme_Fe/js/view/shipping' } } };", "luma", "app/code/Acme/Fe/view/frontend/requirejs-config.js"), "RJS.MAP_OVERRIDE");
});

test("FE-CSS: theme _module.less copy, colours, media queries, global selectors; not on Hyvä", () => {
  has(less(".a { color: red; }", "app/design/frontend/Acme/theme/Magento_Catalog/web/css/source/_module.less"), "CSS.THEME_MODULE_OVERRIDE");
  has(less(".a { color: #111; } .b { color: #222; } .c { color: #333; } .d { color: #444; } .e { color: #555; }"), "CSS.HARDCODED_COLOR");
  lacks(less("@a: #111; @b: #222; @c: #333; @d: #444; @e: #555;"), "CSS.HARDCODED_COLOR");
  has(less("@media (max-width: 767px) { .a { color: @x; } }"), "CSS.RAW_MEDIA_QUERY");
  has(less(".button { color: @x; }"), "CSS.GLOBAL_ELEMENT_SELECTOR");
  lacks(less(".acme-fe .button { color: @x; }"), "CSS.GLOBAL_ELEMENT_SELECTOR");
  lacks(less("@media (max-width: 767px) { .a { color: red; } }", "app/design/frontend/Acme/hyva/web/css/x.less", "hyva"), "CSS.RAW_MEDIA_QUERY");
});

test("FE-EMAIL: subject, vars, header/footer, store option, sender", () => {
  const r = email("<p>{{trans 'Hello %name' name=$customer.name}}</p>");
  has(r, "EMAIL.NO_SUBJECT");
  has(r, "EMAIL.NO_VARS");
  has(r, "EMAIL.NO_HEADER_FOOTER");
  const ok = email('<!--@subject {{trans "Notice"}} @-->\n<!--@vars {"var customer.name":"Name"} @-->\n{{template config_path="design/email/header_template"}}<p>{{trans "Hello %name" name=$customer.name}}</p>{{template config_path="design/email/footer_template"}}');
  for (const id of ["EMAIL.NO_SUBJECT", "EMAIL.NO_VARS", "EMAIL.NO_HEADER_FOOTER"]) lacks(ok, id);
  const php = (s: string) => ids(analyzePhp(`<?php\n${s}`, { path: "app/code/Acme/Fe/Model/Mailer.php", kind: "php" }));
  has(php("$t = $this->transportBuilder->setTemplateIdentifier('acme_notice')->setTemplateOptions(['area' => 'frontend'])->setFrom('noreply@acme.test')->getTransport();"), "MAGENTO.EMAIL.NO_STORE_OPTION");
  has(php("$this->transportBuilder->setTemplateIdentifier('acme_notice')->setFrom('noreply@acme.test');"), "MAGENTO.EMAIL.HARDCODED_SENDER");
  lacks(php("$this->transportBuilder->setTemplateIdentifier('acme_notice')->setTemplateOptions(['area' => 'frontend', 'store' => $id])->setFromByScope('general', $id);"), "MAGENTO.EMAIL.NO_STORE_OPTION");
});
