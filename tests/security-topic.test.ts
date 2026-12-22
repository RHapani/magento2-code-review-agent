import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzePhp } from "../src/analyzers/php-heuristics.js";
import { analyzeXml } from "../src/analyzers/xml/magento-xml.js";
import { analyzeEmailTemplate, analyzeTemplate } from "../src/analyzers/templates.js";
import { fileKind } from "../src/core/files.js";
import { SEC_CHECKS, unknownSecRuleRefs } from "../src/topics/security/checks.js";
import { findTopic, mandatoryTopics, topicRules } from "../src/topics/index.js";
import { z } from "zod";
import { reviewReportShape } from "../src/report/schema.js";
import "../src/engine.js";

const ids = (fs: Array<{ ruleId: string }>) => fs.map(f => f.ruleId);
const php = (src: string, p = "app/code/Acme/Sec/Model/X.php") => ids(analyzePhp(`<?php\n${src}`, { path: p, kind: "php" }));
const phtml = (src: string) => ids(analyzeTemplate(src, { path: "app/code/Acme/Sec/view/frontend/templates/x.phtml", kind: "phtml" }));
const has = (r: string[], id: string) => assert.ok(r.includes(id), `${id} expected in ${r.join(", ")}`);
const lacks = (r: string[], id: string) => assert.ok(!r.includes(id), `${id} not expected in ${r.join(", ")}`);
const xml = (body: string, p: string) => ids(analyzeXml(`<?xml version="1.0"?>\n${body}\n`, { path: p, kind: "xml" }).findings);

test("all 107 security checks, with the checklist's own ids and registered rules", () => {
  assert.equal(SEC_CHECKS.length, 107);
  assert.equal(new Set(SEC_CHECKS.map(c => c.id)).size, 107);
  assert.deepEqual(unknownSecRuleRefs(), []);
  const groups: Record<string, number> = {};
  for (const c of SEC_CHECKS) { const g = c.id.split("-")[1]; groups[g] = (groups[g] ?? 0) + 1; }
  assert.deepEqual(groups, { XSS: 10, SQLI: 8, CSRF: 5, AUTHZ: 9, INPUT: 6, RCE: 7, XXE: 3, SSRF: 3, FILE: 9, SECRET: 6, CRYPTO: 6, SESS: 4, CSP: 4, PAY: 7, RATE: 3, INFO: 5, DEP: 5, MISC: 7 });
  assert.ok(z.object(reviewReportShape).safeParse({ findings: [], mandatoryChecks: [{ id: "SEC-SECRET-001", status: "pass" }] }).success);
});

test("security topic: aliases, focused only, rules", () => {
  assert.equal(findTopic("xss")?.id, "security");
  assert.equal(findTopic("owasp")?.id, "security");
  const t = findTopic("security")!;
  assert.deepEqual(mandatoryTopics(["php"], t).map(x => x.id), ["security"]);
  assert.ok(!mandatoryTopics(["php"]).some(x => x.id === "security"));
  const r = topicRules(t);
  for (const id of ["MAGENTO.SEC.DYNAMIC_CALL", "EMAIL.RAW_VAR", "CSP.UNSAFE_POLICY", "TPL.XSS.UNESCAPED_OUTPUT", "MAGENTO.DB.SQL_INJECTION"]) assert.ok(r.has(id), id);
});

test("XSS: @noEscape on user content, json_encode in templates, raw JSON body, email |raw", () => {
  has(phtml("<?= /* @noEscape */ $block->getComment() ?>"), "TPL.XSS.NOESCAPE_DYNAMIC");
  lacks(phtml("<?= /* @noEscape */ $block->getChildHtml('x') ?>"), "TPL.XSS.NOESCAPE_DYNAMIC");
  has(phtml("<div data-mage-init='<?= json_encode($cfg) ?>'></div>"), "TPL.XSS.JSON_ENCODE");
  has(php("class Index { function execute() { return $this->getResponse()->setBody(json_encode($d)); } }", "app/code/Acme/Sec/Controller/Index/Index.php"), "MAGENTO.CONTROLLER.JSON_RAW_BODY");
  assert.equal(fileKind("app/code/Acme/Sec/view/frontend/email/notify.html"), "email");
  const email = (s: string) => ids(analyzeEmailTemplate(s, { path: "app/code/Acme/Sec/view/frontend/email/notify.html", kind: "email" }));
  has(email("<p>{{var comment|raw}}</p>"), "EMAIL.RAW_VAR");
  lacks(email("<p>{{var formattedBillingAddress|raw}}</p><p>{{var comment}}</p>"), "EMAIL.RAW_VAR");
  has(email("{{trans 'Hi %n' n=$customer.name |raw}}"), "EMAIL.RAW_VAR");
});

test("SQLI: request identifiers, IN implode, expressions, LIKE without escaping", () => {
  has(php("class X { function a() { $dir = $this->getRequest()->getParam('dir'); $c->setOrder('name', $dir); $c->setOrder($this->getRequest()->getParam('sort')); } }"), "MAGENTO.SQL.REQUEST_IDENTIFIER");
  lacks(php("class X { function a() { $s = $this->getRequest()->getParam('sort'); if (!in_array($s, self::ALLOWED, true)) { $s = 'name'; } $c->setOrder($s); } }"), "MAGENTO.SQL.REQUEST_IDENTIFIER");
  lacks(php("class X { function a() { $c->addFieldToFilter('sku', $this->getRequest()->getParam('sku')); } }"), "MAGENTO.SQL.REQUEST_IDENTIFIER");
  has(php("$sql = 'SELECT * FROM t WHERE id IN (' . implode(',', $ids) . ')';"), "MAGENTO.SQL.IN_IMPLODE");
  lacks(php("$this->session->setCustomerDataAsLoggedIn($c);"), "MAGENTO.SQL.IN_IMPLODE");
  has(php("$s->columns(['x' => new \\Zend_Db_Expr('SUM(' . $q . ')')]);"), "MAGENTO.SQL.EXPR_VARIABLE");
  has(php("$c->addFieldToFilter('name', ['like' => '%' . $q . '%']);"), "MAGENTO.SQL.LIKE_UNESCAPED");
  lacks(php("$q = $this->dbHelper->escapeLikeValue($q); $c->addFieldToFilter('name', ['like' => '%' . $q . '%']);"), "MAGENTO.SQL.LIKE_UNESCAPED");
});

test("CSRF/AUTHZ: GET that saves, _validateFormKey, generic ACL, customer id from input, login check, webhook signature", () => {
  const ctl = "app/code/Acme/Sec/Controller/Item/Delete.php";
  has(php("class Delete implements HttpGetActionInterface { function execute() { $this->repo->deleteById((int)$this->getRequest()->getParam('id')); } }", ctl), "MAGENTO.CONTROLLER.GET_STATE_CHANGE");
  lacks(php("class Delete implements HttpPostActionInterface { function execute() { $this->repo->deleteById(1); } }", ctl), "MAGENTO.CONTROLLER.GET_STATE_CHANGE");
  has(php("class A extends Action { protected function _validateFormKey() { return true; } }", ctl), "MAGENTO.CONTROLLER.FORM_KEY_OVERRIDE");
  has(php("class Save extends Action { const ADMIN_RESOURCE = 'Magento_Backend::admin'; }", "app/code/Acme/Sec/Controller/Adminhtml/Item/Save.php"), "MAGENTO.CONTROLLER.ADMIN_RESOURCE_GENERIC");
  has(php("$id = $this->getRequest()->getParam('customer_id');", "app/code/Acme/Sec/Controller/Item/View.php"), "MAGENTO.SECURITY.CUSTOMER_ID_FROM_INPUT");
  has(php("class View implements HttpGetActionInterface { function execute() { $id = $this->customerSession->getCustomerId(); } }", "app/code/Acme/Sec/Controller/Item/View.php"), "MAGENTO.SECURITY.LOGIN_CHECK");
  lacks(php("class View implements HttpGetActionInterface { function execute() { if (!$this->customerSession->isLoggedIn()) { return; } $id = $this->customerSession->getCustomerId(); } }", "app/code/Acme/Sec/Controller/Item/View.php"), "MAGENTO.SECURITY.LOGIN_CHECK");
  const hook = "class Hook implements HttpPostActionInterface, CsrfAwareActionInterface { public function validateForCsrf(RequestInterface $r): ?bool { return true; } function execute() {} }";
  has(php(hook, "app/code/Acme/Sec/Controller/Webhook/Hook.php"), "MAGENTO.SEC.WEBHOOK_NO_SIGNATURE");
  lacks(php(hook.replace("function execute() {}", "function execute() { hash_equals(hash_hmac('sha256', $b, $k), $sig); }"), "app/code/Acme/Sec/Controller/Webhook/Hook.php"), "MAGENTO.SEC.WEBHOOK_NO_SIGNATURE");
});

test("RCE/INPUT: dynamic calls, template filter, layout, regex, create_function, trusted headers", () => {
  has(php("class X { function a() { $cls = $this->getRequest()->getParam('class'); $o = $this->objectManager->create($cls); call_user_func($this->getRequest()->getParam('cb')); } }"), "MAGENTO.SEC.DYNAMIC_CALL");
  has(php("class X { function a() { $t = $this->getRequest()->getParam('text'); return $this->filterProvider->getPageFilter()->filter($t); } }"), "MAGENTO.SEC.TEMPLATE_FILTER_INPUT");
  lacks(php("class X { function a() { return $this->filterProvider->getPageFilter()->filter($this->getPage()->getContent()); } }"), "MAGENTO.SEC.TEMPLATE_FILTER_INPUT");
  has(php("class X { function a() { $this->_view->getLayout()->getUpdate()->addHandle($this->getRequest()->getParam('h')); } }"), "MAGENTO.SEC.LAYOUT_FROM_INPUT");
  has(php("class X { function a() { $q = $this->getRequest()->getParam('q'); preg_match('/' . $q . '/', $s); } }"), "MAGENTO.SEC.REGEX_FROM_INPUT");
  has(php("preg_match('/^(\\w+\\s?)*$/', $s);"), "MAGENTO.SEC.REDOS");
  has(php("$f = create_function('$a', 'return $a;');"), "MAGENTO.SEC.CREATE_FUNCTION");
  has(php("$ip = $this->request->getServer('HTTP_X_FORWARDED_FOR');"), "MAGENTO.SEC.TRUSTED_HEADER");
});

test("FILE: uploads, archives, CSV, private files, raw downloads", () => {
  has(php("class U { function a() { $u = $this->uploaderFactory->create(['fileId' => 'f']); $u->save($dir); } }"), "MAGENTO.SEC.UPLOAD_NO_ALLOWLIST");
  has(php("class U { function a() { $u = $this->uploaderFactory->create(['fileId' => 'f']); $u->setAllowedExtensions(['jpg', 'png']); $u->save($dir); } }"), "MAGENTO.SEC.UPLOAD_NO_CONTENT_CHECK");
  has(php("$u->setAllowedExtensions(['jpg', 'php', 'svg']);"), "MAGENTO.SEC.UPLOAD_DANGEROUS_EXT");
  has(php("$zip->extractTo($target);"), "MAGENTO.SEC.ARCHIVE_EXTRACT");
  has(php("fputcsv($fh, $row);"), "MAGENTO.SEC.CSV_NATIVE");
  has(php("class D { function execute() { readfile($path); } }", "app/code/Acme/Sec/Controller/File/Download.php"), "MAGENTO.SEC.RAW_FILE_OUTPUT");
  has(php("class P { function a() { $d = $this->filesystem->getDirectoryWrite(DirectoryList::MEDIA); $d->writeFile('invoices/' . $n . '.pdf', $c); } }"), "MAGENTO.SEC.PRIVATE_FILE_IN_PUB");
});

test("SECRET/CRYPTO/SESS: frontend secrets, custom crypto, timing, TLS, cookies", () => {
  has(php("class C implements SectionSourceInterface { function getSectionData() { return ['api_secret' => $this->cfg->getSecret(), 'publishable_key' => $k]; } }", "app/code/Acme/Sec/CustomerData/C.php"), "MAGENTO.SEC.SECRET_IN_FRONTEND");
  has(phtml("<!-- api_key: abcd1234 -->"), "TPL.SECRET_IN_HTML_COMMENT");
  has(php("$e = openssl_encrypt($d, 'aes-256-cbc', $k, 0, $iv);"), "MAGENTO.SEC.CUSTOM_CRYPTO");
  has(php("if ($signature === $expected) {}"), "MAGENTO.SEC.TIMING_UNSAFE_COMPARE");
  has(php("curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, false);"), "MAGENTO.SEC.TLS_VERIFY_DISABLED");
  has(php("$client = new Client(['verify' => false]);"), "MAGENTO.SEC.TLS_VERIFY_DISABLED");
  has(php("$m = $this->cookieMetadataFactory->createPublicCookieMetadata()->setHttpOnly(false);"), "MAGENTO.SEC.COOKIE_INSECURE");
});

test("PAY/INFO/DEP/MISC: card data, client prices, admin URL, backdoors, patches, headers, mail, logs", () => {
  has(php("$payment->setAdditionalInformation('cc_number', $n);"), "MAGENTO.SEC.CARD_DATA_STORED");
  has(php("class X { function a() { $item->setCustomPrice($this->getRequest()->getParam('price')); } }", "app/code/Acme/Sec/Controller/Cart/Add.php"), "MAGENTO.SEC.CLIENT_PRICE");
  has(php("$item->setCustomPrice($p);", "app/code/Acme/Sec/Observer/Price.php"), "MAGENTO.SEC.CUSTOM_PRICE");
  has(php("$u = $this->backendUrl->getUrl('adminhtml/dashboard');", "app/code/Acme/Sec/Block/Header.php"), "MAGENTO.SEC.ADMIN_URL_FRONTEND");
  has(php("eval(base64_decode($x));"), "MAGENTO.SEC.OBFUSCATED_CODE");
  has(php("class P implements DataPatchInterface { function apply() { $u = $this->userFactory->create(); $u->setPassword('x'); } }", "app/code/Acme/Sec/Setup/Patch/Data/AddAdmin.php"), "MAGENTO.SEC.PATCH_ADMIN_USER");
  has(php("$this->configWriter->save('twofactorauth/general/enable', 0);", "app/code/Acme/Sec/Setup/Patch/Data/Cfg.php"), "MAGENTO.SEC.SECURITY_CONFIG_CHANGED");
  has(php("mail($to, $subject, $body, $headers);"), "MAGENTO.SEC.NATIVE_MAIL");
  lacks(php("$this->transport->mail($x);"), "MAGENTO.SEC.NATIVE_MAIL");
  has(php("$this->getResponse()->setHeader('Access-Control-Allow-Origin', '*');"), "MAGENTO.SEC.CORS_WILDCARD");
  has(php("$this->getResponse()->clearHeader('X-Frame-Options');"), "MAGENTO.SEC.FRAME_OPTIONS");
  has(php("class X { function a() { $n = $this->getRequest()->getParam('name'); $this->logger->info('Name: ' . $n); } }"), "MAGENTO.SEC.LOG_INJECTION");
  has(php("class X { function a() { $this->transportBuilder->setReplyTo($this->getRequest()->getParam('email')); } }"), "MAGENTO.SEC.MAIL_HEADER_INPUT");
  has(php("phpinfo();", "pub/info.php"), "MAGENTO.SEC.DEBUG_SCRIPT");
  has(php("$v = $this->productMetadata->getVersion();", "app/code/Acme/Sec/Block/Footer.php"), "MAGENTO.SEC.VERSION_EXPOSED");
  has(php("class R extends AbstractRenderer { public function render(DataObject $row) { return $row->getData('comment'); } }", "app/code/Acme/Sec/Block/Adminhtml/Grid/Renderer/Comment.php"), "MAGENTO.SEC.GRID_RENDERER_RAW");
  lacks(php("class R extends AbstractRenderer { public function render(DataObject $row) { return $this->escapeHtml($row->getData('comment')); } }", "app/code/Acme/Sec/Block/Adminhtml/Grid/Renderer/Comment.php"), "MAGENTO.SEC.GRID_RENDERER_RAW");
});

test("XML: CSP policies, security defaults, html grid cells, generic webapi resource", () => {
  has(xml(`<config xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:module:Magento_Store:etc/config.xsd"><default><csp><policies><storefront><scripts><eval>1</eval></scripts></storefront></policies></csp><twofactorauth><general><enable>0</enable></general></twofactorauth></default></config>`, "app/code/Acme/Sec/etc/config.xml"), "CSP.UNSAFE_POLICY");
  has(xml(`<config xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:module:Magento_Store:etc/config.xsd"><default><twofactorauth><general><enable>0</enable></general></twofactorauth></default></config>`, "app/code/Acme/Sec/etc/config.xml"), "CONFIG.SECURITY_WEAKENED");
  lacks(xml(`<config xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:module:Magento_Store:etc/config.xsd"><default><csp><policies><storefront><scripts><inline>1</inline></scripts></storefront></policies></csp></default></config>`, "vendor/magento/module-csp/etc/config.xml"), "CSP.UNSAFE_POLICY");
  has(xml(`<csp_whitelist xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:module:Magento_Csp:etc/csp_whitelist.xsd"><policies><policy id="script-src"><values><value id="x" type="host">'unsafe-eval'</value></values></policy></policies></csp_whitelist>`, "app/code/Acme/Sec/etc/csp_whitelist.xml"), "CSP.UNSAFE_POLICY");
  has(xml(`<listing xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:module:Magento_Ui:etc/ui_configuration.xsd"><columns name="c"><column name="note"><settings><bodyTmpl>ui/grid/cells/html</bodyTmpl></settings></column></columns></listing>`, "app/code/Acme/Sec/view/adminhtml/ui_component/acme_listing.xml"), "UI.GRID_HTML_CELL");
  has(xml(`<routes xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:noNamespaceSchemaLocation="urn:magento:module:Magento_Webapi:etc/webapi.xsd"><route url="/V1/acme/items" method="GET"><service class="Acme\\Sec\\Api\\ItemRepositoryInterface" method="getList"/><resources><resource ref="Magento_Backend::admin"/></resources></route></routes>`, "app/code/Acme/Sec/etc/webapi.xml"), "WEBAPI.GENERIC_RESOURCE");
});
