# Security checklist: verifying SEC-XSS-001 … SEC-MISC-007

Load this for a `security` review. Treat every value from the request, headers, cookies, API payloads, GraphQL args, imported files, third-party responses, message-queue payloads and **database content written by users or admins** as untrusted.

The evidence lists all 107 checks with their rule hits. Rule hits are candidates only: trace each one from source to sink and report it only when the path is real. "AI-guided" checks have no static rule; decide them by reading the code. Never read or print env.php, auth.json or .env values.

## SEC-XSS: Output escaping

| ID | Check | Rules |
|----|-------|-------|
| SEC-XSS-001 | Every dynamic value in .phtml escaped with the right $escaper method for its context: escapeHtml (text), escapeHtmlAttr (attribute), escapeUrl (href/src), escapeJs (JS string), escapeCss (CSS) | `TPL.XSS.UNESCAPED_OUTPUT`, `TPL.XSS.WRONG_CONTEXT`, `TPL.DEPRECATED_BLOCK_ESCAPE` |
| SEC-XSS-002 | /* @noEscape */ only for provably safe values (getChildHtml output, integers, JSON from SerializerInterface with hex flags); each usage justified | `TPL.XSS.NOESCAPE_DYNAMIC` |
| SEC-XSS-003 | JSON embedded in HTML (x-magento-init, data-mage-init) produced by the Json / JsonHexTag serializer and escaped for attribute context when inside an attribute | `TPL.XSS.JSON_ENCODE`, `TPL.XSS.WRONG_CONTEXT` |
| SEC-XSS-004 | No user/admin-controlled content echoed raw in admin (grid columns, order comments, customer names, addresses, product names, CMS titles) | `MAGENTO.SEC.GRID_RENDERER_RAW`, `UI.GRID_HTML_CELL`, `TPL.XSS.UNESCAPED_OUTPUT` |
| SEC-XSS-005 | JS: no innerHTML, outerHTML, document.write, insertAdjacentHTML, jQuery .html()/.append()/.prepend()/$(html) with untrusted data; use textContent/.text() or escape | `JS.DOM_XSS`, `JS.JQUERY_HTML`, `TPL.DOM_XSS` |
| SEC-XSS-006 | Knockout html: binding / {{html}} only with sanitized content; prefer text:; no ko html with user data in UI component templates | `TPL.KO.HTML_BINDING`, `TPL.ALPINE.X_HTML` |
| SEC-XSS-007 | Email templates: variables via {{var}} (escaped by default); no \\|raw on user data | `EMAIL.RAW_VAR` |
| SEC-XSS-008 | Admin forms/UI components that render HTML content (WYSIWYG, notes) restrict allowed tags | AI-guided |
| SEC-XSS-009 | Error/success messages built from user input are escaped (escapeHtml in the phrase argument, or addComplexErrorMessage with a renderer) | AI-guided |
| SEC-XSS-010 | Correct Content-Type for JSON responses (JsonFactory) | `MAGENTO.CONTROLLER.JSON_RAW_BODY` |

## SEC-SQLI: SQL injection

| ID | Check | Rules |
|----|-------|-------|
| SEC-SQLI-001 | No concatenation/interpolation of external values into SQL, where(), having(), order(), join conditions | `MAGENTO.DB.SQL_INJECTION`, `MAGENTO.DB.WHERE_CONCAT`, `MAGENTO.SQL.REQUEST_IDENTIFIER` |
| SEC-SQLI-002 | Values bound: where('col = ?', $v), quoteInto, named binds in fetchAll($select, [':id' => $id]) | `MAGENTO.DB.WHERE_CONCAT`, `MAGENTO.DB.SQL_INJECTION` |
| SEC-SQLI-003 | Identifiers (column/table/sort field/direction) whitelisted, then quoteIdentifier; never a request param directly as sort field or direction | `MAGENTO.SQL.REQUEST_IDENTIFIER` |
| SEC-SQLI-004 | Zend_Db_Expr / Sql\Expression never contains unvalidated input | `MAGENTO.SQL.EXPR_VARIABLE` |
| SEC-SQLI-005 | addFieldToFilter / addAttributeToFilter field names from a whitelist, not the request | `MAGENTO.SQL.REQUEST_IDENTIFIER` |
| SEC-SQLI-006 | IN (...) lists built with bound arrays (where('id IN (?)', $ids)) after casting to int | `MAGENTO.SQL.IN_IMPLODE` |
| SEC-SQLI-007 | LIKE patterns escape % and _ from user input | `MAGENTO.SQL.LIKE_UNESCAPED`, `MAGENTO.PERF.LIKE_LEADING_WILDCARD` |
| SEC-SQLI-008 | Raw query() / multiQuery with dynamic SQL reviewed line by line | `MAGENTO.DB.RAW_QUERY`, `MAGENTO.DB.SQL_INJECTION` |

## SEC-CSRF: Request forgery

| ID | Check | Rules |
|----|-------|-------|
| SEC-CSRF-001 | State-changing actions accept POST only (HttpPostActionInterface); GET never modifies data | `MAGENTO.CONTROLLER.GET_STATE_CHANGE`, `MAGENTO.CONTROLLER.HTTP_METHOD` |
| SEC-CSRF-002 | Form key in forms ($block->getBlockHtml('formkey')) and AJAX POSTs (form_key); validation not bypassed | `TPL.FORM_KEY`, `MAGENTO.CONTROLLER.CSRF_DISABLED` |
| SEC-CSRF-003 | validateForCsrf() returns true only for external webhooks that verify a signature/HMAC/token instead | `MAGENTO.CONTROLLER.CSRF_DISABLED`, `MAGENTO.SEC.WEBHOOK_NO_SIGNATURE` |
| SEC-CSRF-004 | Admin mass actions and deletes are POST with form key | `MAGENTO.CONTROLLER.GET_STATE_CHANGE` |
| SEC-CSRF-005 | No custom _validateFormKey overrides that weaken checks | `MAGENTO.CONTROLLER.FORM_KEY_OVERRIDE` |

## SEC-AUTHZ: Authorization and access control

| ID | Check | Rules |
|----|-------|-------|
| SEC-AUTHZ-001 | Admin controllers define ADMIN_RESOURCE with a specific resource (not Magento_Backend::admin) present in acl.xml; _isAllowed() not overridden to true | `MAGENTO.CONTROLLER.ADMIN_ACL`, `MAGENTO.CONTROLLER.ADMIN_RESOURCE_GENERIC`, `ACL.UNDEFINED_RESOURCE` |
| SEC-AUTHZ-002 | Each admin action (view/edit/save/delete/export) has an appropriate ACL resource; menu and system config sections bound to ACL | `MAGENTO.CONTROLLER.ADMIN_ACL`, `MENU.NO_RESOURCE`, `SYSTEM.SECTION_ACL`, `UI.ACL_MISSING` |
| SEC-AUTHZ-003 | webapi.xml: anonymous only for public data; customer endpoints use self with forced %customer_id%; admin endpoints use specific ACL resources | `WEBAPI.ANONYMOUS`, `WEBAPI.MINE_WITHOUT_FORCE`, `WEBAPI.GENERIC_RESOURCE` |
| SEC-AUTHZ-004 | IDOR: every entity accessed by ID from request checks ownership (customer/store/website); customer ID from session/token, never from request | `MAGENTO.SECURITY.IDOR`, `MAGENTO.SECURITY.CUSTOMER_ID_FROM_INPUT`, `WEBAPI.MINE_WITHOUT_FORCE` |
| SEC-AUTHZ-005 | GraphQL resolvers check getIsCustomer() / getUserId() for customer data and throw GraphQlAuthorizationException | `MAGENTO.GQL.MISSING_AUTH` |
| SEC-AUTHZ-006 | Multi-store/website isolation: data filtered by current store/website where scoped; B2B shared catalog/company permissions respected | AI-guided |
| SEC-AUTHZ-007 | Guest flows (guest order view, guest cart) validate masked IDs / protect code / email+lastname | AI-guided |
| SEC-AUTHZ-008 | Admin user role scope (Commerce admin GWS) respected for custom grids/actions | AI-guided |
| SEC-AUTHZ-009 | Frontend controllers needing login check isLoggedIn() (or AccountInterface plugins) and redirect/403 | `MAGENTO.SECURITY.LOGIN_CHECK` |

## SEC-INPUT: Input validation

| ID | Check | Rules |
|----|-------|-------|
| SEC-INPUT-001 | All input validated for type, length, format, range (cast ints, EmailAddress validator, enums against whitelist) | `PHP.SUPERGLOBAL`, `MAGENTO.API.ARGS_NOT_VALIDATED` |
| SEC-INPUT-002 | Mass assignment: no setData($request->getParams()) / addData($post); privileged fields (customer_id, group_id, price, status, is_active, store_id) ignored from input | `PHP.MASS_ASSIGNMENT`, `MAGENTO.SECURITY.CUSTOMER_ID_FROM_INPUT` |
| SEC-INPUT-003 | Server-side validation even when the frontend validates | AI-guided |
| SEC-INPUT-004 | Regexes safe from ReDoS (no nested quantifiers on user input); preg_* errors handled | `MAGENTO.SEC.REDOS`, `MAGENTO.SEC.REGEX_FROM_INPUT` |
| SEC-INPUT-005 | Array params expected as scalar (and vice versa) handled (?id[]=1 type confusion) | AI-guided |
| SEC-INPUT-006 | X-Forwarded-For, Host, Referer not trusted for security decisions; use RemoteAddress with trusted proxies | `MAGENTO.SEC.TRUSTED_HEADER` |

## SEC-RCE: Code execution and injection

| ID | Check | Rules |
|----|-------|-------|
| SEC-RCE-001 | No eval, assert(string), create_function, preg_replace /e, exec/system/shell_exec/passthru/proc_open/popen/backticks; unavoidable shell: escapeshellarg + fixed command + Symfony Process with array args | `PHP.EVAL`, `MAGENTO.SEC.CREATE_FUNCTION`, `PHP.SHELL_EXEC` |
| SEC-RCE-002 | No unserialize() on untrusted data; use JSON, or ['allowed_classes' => false] | `PHP.UNSAFE.DESERIALIZE`, `PHP.NATIVE_SERIALIZE` |
| SEC-RCE-003 | No dynamic class instantiation/method call from user input ($objectManager->create($param), call_user_func($param), $obj->$method()) unless whitelisted | `MAGENTO.SEC.DYNAMIC_CALL` |
| SEC-RCE-004 | No include/require with dynamic paths | `PHP.FILE.INCLUDE_VARIABLE` |
| SEC-RCE-005 | Template injection: user input never passed to Filter\Template, the email template filter or the CMS filter ({{block}}, {{var}}, {{config}}) | `MAGENTO.SEC.TEMPLATE_FILTER_INPUT` |
| SEC-RCE-006 | Layout XML or UI component XML not built from user input; widget parameters validated | `MAGENTO.SEC.LAYOUT_FROM_INPUT` |
| SEC-RCE-007 | PHAR deserialization: no file functions on user-controlled paths that could accept phar:// | `PHP.PATH_TRAVERSAL`, `PHP.SSRF` |

## SEC-XXE: XML

| ID | Check | Rules |
|----|-------|-------|
| SEC-XXE-001 | Untrusted XML parsed with external entities disabled: no LIBXML_NOENT/LIBXML_DTDLOAD; LIBXML_NONET; reject DOCTYPE when not needed | `PHP.XXE` |
| SEC-XXE-002 | simplexml_load_string / DOMDocument::loadXML on third-party responses or uploads reviewed | `PHP.XXE` |
| SEC-XXE-003 | Platform kept patched (REST payload XXE, 2024); custom deserializers don't reintroduce entity expansion | AI-guided |

## SEC-SSRF: Server-side request forgery and redirects

| ID | Check | Rules |
|----|-------|-------|
| SEC-SSRF-001 | Server-side fetching of URLs from input restricted: https only, host whitelist, block private/loopback/link-local/metadata IPs, resolve then check, no redirects to internal | `PHP.SSRF` |
| SEC-SSRF-002 | Image/feed import URLs validated the same way | `PHP.SSRF` |
| SEC-SSRF-003 | Open redirect: redirect targets from request (referer, return_url, success_url, uenc) validated as internal (RedirectInterface, HostChecker::isOwnOrigin) | `PHP.OPEN_REDIRECT`, `JS.OPEN_REDIRECT` |

## SEC-FILE: Files and uploads

| ID | Check | Rules |
|----|-------|-------|
| SEC-FILE-001 | Uploads via UploaderFactory / File\Uploader with setAllowedExtensions whitelist, setAllowRenameFiles(true), setFilesDispersion as appropriate | `MAGENTO.SEC.UPLOAD_NO_ALLOWLIST`, `PHP.FILE.UPLOAD` |
| SEC-FILE-002 | Never allow php, phtml, phar, php3-8, pht, shtml, htaccess, svg (unless sanitized), html, js, exe uploads | `MAGENTO.SEC.UPLOAD_DANGEROUS_EXT` |
| SEC-FILE-003 | MIME type + extension + content validation (image adapter validateUploadFile for images) | `MAGENTO.SEC.UPLOAD_NO_CONTENT_CHECK` |
| SEC-FILE-004 | Files stored outside webroot or in non-executable pub/media subfolders; private files not under pub/media and served through an authorized controller (FileFactory) | `MAGENTO.SEC.PRIVATE_FILE_IN_PUB` |
| SEC-FILE-005 | Path traversal: file names sanitized (basename, no .., no null bytes), resolved path verified inside the intended directory | `PHP.PATH_TRAVERSAL`, `PHP.FILE.WRITE` |
| SEC-FILE-006 | File size limits enforced | AI-guided |
| SEC-FILE-007 | Downloads set Content-Disposition: attachment and the correct content type; no directory listing | `MAGENTO.SEC.RAW_FILE_OUTPUT`, `NGINX.AUTOINDEX` |
| SEC-FILE-008 | Zip/archive extraction protected against zip-slip and zip bombs | `MAGENTO.SEC.ARCHIVE_EXTRACT` |
| SEC-FILE-009 | CSV/XLS exports protect against formula injection (prefix = + - @ with ') | `MAGENTO.SEC.CSV_NATIVE` |

## SEC-SECRET: Secrets and sensitive data

| ID | Check | Rules |
|----|-------|-------|
| SEC-SECRET-001 | No hardcoded API keys, passwords, tokens, private keys, DB credentials in code, config.xml or tests | `PHP.HARDCODED_SECRET`, `JS.HARDCODED_SECRET`, `CONFIG.DEFAULT_SECRET`, `INFRA.SECRET_IN_FILE` |
| SEC-SECRET-002 | Secret config fields: type obscure + Encrypted backend model; registered as sensitive in TypePool so they aren't dumped to config.php | `SYSTEM.OBSCURE_NOT_ENCRYPTED` |
| SEC-SECRET-003 | No secrets, passwords, tokens, full card data, CVV or excessive PII in logs, exceptions or debug output; payloads masked | `PHP.LOG.SENSITIVE_DATA`, `MAGENTO.API.LOG_PAYLOAD`, `PHP.EXCEPTION.MESSAGE_EXPOSED` |
| SEC-SECRET-004 | No secrets in frontend JS config, customer-data sections, HTML comments or GraphQL schema | `MAGENTO.SEC.SECRET_IN_FRONTEND`, `TPL.SECRET_IN_HTML_COMMENT`, `GQL.SCHEMA.SENSITIVE_FIELD`, `JS.HARDCODED_SECRET` |
| SEC-SECRET-005 | .env, auth.json, env.php, keys, dumps not committed | `SECURITY.SECRET_FILE_TRACKED`, `INFRA.GITIGNORE_ENV` |
| SEC-SECRET-006 | PII exposure minimised in APIs and exports; GDPR deletion/anonymisation considered for new customer data tables | `GQL.SCHEMA.SENSITIVE_FIELD`, `MAGENTO.API.FULL_DATA_RESPONSE` |

## SEC-CRYPTO: Cryptography and randomness

| ID | Check | Rules |
|----|-------|-------|
| SEC-CRYPTO-001 | Encryption via EncryptorInterface (no custom openssl_* with hardcoded keys/IVs, never mcrypt) | `MAGENTO.SEC.CUSTOM_CRYPTO`, `PHP.WEAK_CRYPTO` |
| SEC-CRYPTO-002 | Passwords hashed via EncryptorInterface::getHash($pw, true) / platform hashing; never md5/sha1/plain | `PHP.WEAK_CRYPTO` |
| SEC-CRYPTO-003 | Tokens/nonces from Math\Random::getRandomString / random_bytes; never rand, mt_rand, uniqid, md5(time()) | `PHP.WEAK_RANDOM` |
| SEC-CRYPTO-004 | Secret comparisons with hash_equals (timing-safe) | `MAGENTO.SEC.TIMING_UNSAFE_COMPARE` |
| SEC-CRYPTO-005 | Webhook signatures verified (HMAC-SHA256) with timestamp tolerance and replay protection | `MAGENTO.SEC.WEBHOOK_NO_SIGNATURE`, `MAGENTO.SEC.TIMING_UNSAFE_COMPARE` |
| SEC-CRYPTO-006 | TLS verification never disabled (CURLOPT_SSL_VERIFYPEER => false, verify => false) | `MAGENTO.SEC.TLS_VERIFY_DISABLED` |

## SEC-SESS: Sessions and cookies

| ID | Check | Rules |
|----|-------|-------|
| SEC-SESS-001 | Cookies via CookieManagerInterface + CookieMetadataFactory with HttpOnly, Secure, SameSite, path and duration set | `PHP.COOKIE.NATIVE`, `MAGENTO.SEC.COOKIE_INSECURE` |
| SEC-SESS-002 | No sensitive data in cookies or localStorage/sessionStorage | `JS.SENSITIVE_STORAGE`, `MAGENTO.SEC.COOKIE_INSECURE` |
| SEC-SESS-003 | Session regenerated on privilege change (login); core login flows not bypassed | AI-guided |
| SEC-SESS-004 | Custom auth/login flows (OTP, social login, SSO, login as customer) have rate limiting, token expiry, single use and audit logging | AI-guided |

## SEC-CSP: Content Security Policy

| ID | Check | Rules |
|----|-------|-------|
| SEC-CSP-001 | csp_whitelist.xml adds only specific hosts; no wildcard *, no unsafe-inline/unsafe-eval additions | `CSP.WILDCARD`, `CSP.UNSAFE_POLICY` |
| SEC-CSP-002 | Inline scripts rendered via SecureHtmlRenderer::renderTag() / renderEventListenerAsTag() (nonces/hashes; strict mode on checkout, PCI DSS 4.0) | `TPL.CSP.INLINE_SCRIPT` |
| SEC-CSP-003 | No inline event handlers (onclick=...) in templates | `TPL.CSP.INLINE_HANDLER` |
| SEC-CSP-004 | Third-party scripts on payment pages inventoried and justified | `TPL.EXTERNAL_SCRIPT`, `JS.DYNAMIC_SCRIPT`, `LAYOUT.REMOTE_ASSET` |

## SEC-PAY: Payment, pricing and business-logic abuse

| ID | Check | Rules |
|----|-------|-------|
| SEC-PAY-001 | Never store PAN, CVV, track data; tokenization/hosted fields; no card data in logs/quotes/order additional_information | `MAGENTO.SEC.CARD_DATA_STORED`, `PHP.LOG.SENSITIVE_DATA` |
| SEC-PAY-002 | Prices, discounts, totals, shipping cost, tax never taken from client input; recalculated server-side | `MAGENTO.SEC.CLIENT_PRICE` |
| SEC-PAY-003 | setCustomPrice / setOriginalCustomPrice only from trusted admin/B2B logic | `MAGENTO.SEC.CUSTOM_PRICE`, `MAGENTO.SEC.CLIENT_PRICE` |
| SEC-PAY-004 | Coupon, gift card, reward point, store credit usage protected against race conditions (locks / LockManager / atomic updates) and brute force | `MAGENTO.SEC.TIMING_UNSAFE_COMPARE` |
| SEC-PAY-005 | Quantity limits, negative quantities and stock checks enforced server-side | AI-guided |
| SEC-PAY-006 | Payment callbacks/IPN verify signature, amount, currency and order state before invoicing; idempotent on duplicates | `MAGENTO.SEC.WEBHOOK_NO_SIGNATURE`, `MAGENTO.CONTROLLER.CSRF_DISABLED` |
| SEC-PAY-007 | Order state transitions validated (can't ship/refund unpaid or foreign orders) | AI-guided |

## SEC-RATE: Abuse protection

| ID | Check | Rules |
|----|-------|-------|
| SEC-RATE-001 | Public forms (contact, newsletter, review, custom forms, OTP, coupon apply, gift card check) have CAPTCHA/reCAPTCHA and/or rate limiting | AI-guided |
| SEC-RATE-002 | Public APIs (anonymous REST/GraphQL) protected against enumeration and abuse | `WEBAPI.ANONYMOUS`, `GQL.QUERY_LIMITS_RAISED` |
| SEC-RATE-003 | No user enumeration via different error messages (login, password reset, registration) | AI-guided |

## SEC-INFO: Information disclosure and error handling

| ID | Check | Rules |
|----|-------|-------|
| SEC-INFO-001 | No stack traces, SQL errors, file paths or exception messages shown to end users; generic message + logged detail | `PHP.EXCEPTION.MESSAGE_EXPOSED`, `PHP.DEBUG.OUTPUT` |
| SEC-INFO-002 | No debug endpoints, phpinfo(), test scripts, adminer, backup files shipped | `PHP.INFO_DISCLOSURE`, `MAGENTO.SEC.DEBUG_SCRIPT` |
| SEC-INFO-003 | API errors don't leak internal data; LocalizedException messages are safe to show | `MAGENTO.API.GENERIC_EXCEPTION`, `MAGENTO.GQL.EXCEPTION_TYPE`, `PHP.EXCEPTION.MESSAGE_EXPOSED` |
| SEC-INFO-004 | Version/vendor info not exposed unnecessarily in headers/HTML | `MAGENTO.SEC.VERSION_EXPOSED`, `NGINX.SERVER_TOKENS` |
| SEC-INFO-005 | Admin URL not hardcoded or exposed in frontend code | `MAGENTO.SEC.ADMIN_URL_FRONTEND` |

## SEC-DEP: Dependencies and supply chain

| ID | Check | Rules |
|----|-------|-------|
| SEC-DEP-001 | composer audit clean or exceptions documented; no abandoned packages | AI-guided |
| SEC-DEP-002 | Version constraints reasonable (no *, no dev-master in production) | `COMPOSER.LOOSE_CONSTRAINT`, `COMPOSER.STABILITY` |
| SEC-DEP-003 | Third-party JS from trusted sources with SRI where possible; no unvetted minified libraries | `TPL.EXTERNAL_SCRIPT`, `LAYOUT.REMOTE_ASSET`, `JS.DYNAMIC_SCRIPT` |
| SEC-DEP-004 | Magento security patches / latest patch release applied; module doesn't pin vulnerable core versions | `COMPOSER.LOOSE_CONSTRAINT` |
| SEC-DEP-005 | Extensions reviewed for backdoors (obfuscated code, base64_decode + eval, remote code loading, admin users created in patches) | `MAGENTO.SEC.OBFUSCATED_CODE`, `MAGENTO.SEC.PATCH_ADMIN_USER`, `PHP.EVAL` |

## SEC-MISC: Other

| ID | Check | Rules |
|----|-------|-------|
| SEC-MISC-001 | Email header injection: names/subjects from input stripped of CR/LF; send via TransportBuilder | `MAGENTO.SEC.NATIVE_MAIL`, `MAGENTO.SEC.MAIL_HEADER_INPUT` |
| SEC-MISC-002 | Log injection: CR/LF stripped from user values written to logs | `MAGENTO.SEC.LOG_INJECTION` |
| SEC-MISC-003 | Clickjacking protections (X-Frame-Options) not weakened | `MAGENTO.SEC.FRAME_OPTIONS`, `NGINX.SECURITY_HEADERS` |
| SEC-MISC-004 | CORS headers not set to * with credentials | `MAGENTO.SEC.CORS_WILDCARD` |
| SEC-MISC-005 | Race conditions on balances/stock/unique codes handled with locks or atomic SQL | AI-guided |
| SEC-MISC-006 | Data patches don't create admin users, change admin passwords or alter security config silently | `MAGENTO.SEC.PATCH_ADMIN_USER`, `MAGENTO.SEC.SECURITY_CONFIG_CHANGED` |
| SEC-MISC-007 | 2FA (Magento_TwoFactorAuth) and admin security config not disabled by module code | `MAGENTO.SEC.SECURITY_CONFIG_CHANGED`, `CONFIG.SECURITY_WEAKENED`, `INFRA.CONFIG_SECURITY_MODULE_DISABLED` |

## Facts behind the checks

- Escape output for its context with the Escaper: `escapeHtml`, `escapeHtmlAttr`, `escapeUrl`, `escapeJs`, `escapeCss`. Knockout `html` bindings need the `UnsanitizedHtml` suffix on the source property (Adobe: cross-site scripting).
- The email template filter applies `|escape` to `{{var}}` and `{{trans}}` by default; `|raw` turns it off (`Magento\Email\Model\Template\Filter::varDirective()` / `transDirective()`). Since 2.3.4 templates run in strict mode and cannot call methods from `{{var}}` (Adobe: migrate custom email templates).
- `Http<Method>ActionInterface` restricts an action to that HTTP method; CSRF validation applies to non-GET requests, and `CsrfAwareActionInterface` lets an action handle its own validation, for example a webhook (Adobe: CSRF).
- Inline scripts go through `SecureHtmlRenderer` (`renderTag`, `renderEventListenerAsTag`) so CSP can allow them; payment pages run CSP in restrict mode from 2.4.7 (Adobe: content security policies).
- Uploads: allow-list extensions, store private files outside `pub/`, randomize names, check the resolved path (Adobe: file uploads).
- SSRF: do not fetch URLs taken from input; if needed, restrict scheme and host and do not return the response body (Adobe: server-side request forgery).
- Hash passwords and encrypt secrets with `EncryptorInterface` (`getHash`/`isValidHash`, `encrypt`/`decrypt`) (Adobe: security best practices).
- `Magento\Framework\Filesystem\Driver\File::filePutCsv()` prefixes cells that start with `=`, `+` or `-` with a space; native `fputcsv()` and the `@` prefix are not covered (Magento source).
- Magento's log handler builds `LineFormatter(null, null, true)`, which keeps line breaks in messages, so CR/LF from input must be stripped before logging (Magento source).
- `Magento\Framework\DB\Helper\AbstractHelper::escapeLikeValue()` escapes `%` and `_` for LIKE; `Magento\Framework\Url\HostChecker::isOwnOrigin()` checks redirect targets; `CookieMetadataFactory::createSensitiveCookieMetadata()` makes HttpOnly cookies (Magento source).
- Magento core already enables `inline` (and `eval` for some admin policies) in `Magento_Csp` `etc/config.xml`; only third-party modules that relax policies are flagged.
- APSB24-40 (2024) fixed a critical XXE in Adobe Commerce; keep the platform on a patched release.

## Sources (checked 2026-12-21)

- https://developer.adobe.com/commerce/php/development/security/cross-site-scripting
- https://developer.adobe.com/commerce/php/development/security/cross-site-request-forgery/
- https://developer.adobe.com/commerce/php/development/security/content-security-policies
- https://developer.adobe.com/commerce/php/development/security/file-uploads
- https://developer.adobe.com/commerce/php/development/security/server-side-request-forgery/
- https://developer.adobe.com/commerce/php/development/security/authorization/
- https://developer.adobe.com/commerce/php/best-practices/extensions/security
- https://developer.adobe.com/commerce/frontend-core/guide/templates/email-migration
- https://developer.adobe.com/commerce/webapi/rest/use-rest/anonymous-api-security
- https://helpx.adobe.com/security/products/magento/apsb24-40.html
- https://github.com/magento/magento2/blob/2.4-develop/app/code/Magento/Email/Model/Template/Filter.php
- https://github.com/magento/magento2/blob/2.4-develop/lib/internal/Magento/Framework/Filesystem/Driver/File.php
- https://github.com/magento/magento2/blob/2.4-develop/lib/internal/Magento/Framework/Logger/Handler/Base.php
