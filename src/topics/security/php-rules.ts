/**
 * Security topic: PHP and PHTML rules for the SEC-* checklist items that the
 * core analyzers and other topics do not cover. Run by the PHP analyzer through
 * src/topics/analyzers.ts.
 */
import { lineOf } from "../../analyzers/source.js";
import type { PatternRule } from "../../analyzers/rule-engine.js";
import type { PhpScan } from "../../analyzers/topic-hooks.js";
import { defineRules, makeFinding, ruleMap, type ReviewFinding, type RuleMeta } from "../../analyzers/types.js";

const PHP: RuleMeta["kinds"] = ["php"];
const TPL: RuleMeta["kinds"] = ["phtml"];
const PHP_TPL: RuleMeta["kinds"] = ["php", "phtml"];
const TEST_PATH = /\/Test\/|\/tests?\//i;
const ADMIN_PATH = /\/(Adminhtml|adminhtml|Backend)\//;

type Rule = Omit<PatternRule, "category"> & { category?: string };
const sec = (rules: Rule[]): PatternRule[] => defineRules<PatternRule>(rules.map(r => ({ category: "security", ...r }) as PatternRule));

/** Line/pattern based rules. */
export const securityPatternRules: PatternRule[] = sec([
  // ---- SEC-XSS ----
  {
    id: "TPL.XSS.NOESCAPE_DYNAMIC",
    severity: "high",
    confidence: "medium",
    title: "@noEscape on a value that can hold user or admin content",
    on: "raw",
    pattern: /\/\*\s*@noEscape\s*\*\/\s*[^;?]*?(->get(?:Request|Param|Post|Data|Comment|Name|Title|Content|Description|Label|Message|Value|Text|Note|Address|Email|Query|Street|City)(?!\w*(Html|Json|JsLayout|Config|Count|Id|Qty|Url)\s*\()\w*\s*\(|\$_(GET|POST|REQUEST|COOKIE))/,
    explanation: "@noEscape tells reviewers and the PHPCS sniff that the value is already safe; names, comments, titles, labels and request data can hold HTML written by customers or admins.",
    recommendation: "Escape the value with $escaper->escapeHtml()/escapeHtmlAttr()/escapeUrl()/escapeJs() for its context; keep @noEscape only for provably safe output (getChildHtml, integers, JSON from the serializer) and justify each use.",
    manual: true,
    kinds: TPL
  },
  {
    id: "TPL.XSS.JSON_ENCODE",
    severity: "medium",
    confidence: "medium",
    title: "json_encode() used for JSON in a template",
    pattern: /(?<![\w>:$])json_encode\s*\(/,
    explanation: "Plain json_encode() does not hex-encode <, >, & and quotes, so a value containing </script> or a quote can break out of a script block or attribute.",
    recommendation: "Build the JSON with Magento\\Framework\\Serialize\\Serializer\\JsonHexTag (or Json in a ViewModel) and escape it with escapeHtmlAttr() when it is inside an attribute such as data-mage-init.",
    manual: true,
    kinds: TPL
  },
  {
    id: "TPL.SECRET_IN_HTML_COMMENT",
    severity: "high",
    confidence: "medium",
    title: "Secret-looking value in an HTML comment",
    on: "raw",
    pattern: /<!--[^>]*\b(password|passwd|api[_-]?key|secret|access[_-]?token|private[_-]?key)\b\s*[:=]/i,
    explanation: "HTML comments are sent to every visitor and cached by the full page cache and CDNs.",
    recommendation: "Remove the value from the template; keep secrets in encrypted configuration and never render them.",
    manual: true,
    kinds: ["phtml", "html"]
  },
  {
    id: "MAGENTO.CONTROLLER.JSON_RAW_BODY",
    severity: "medium",
    confidence: "medium",
    title: "Controller writes JSON into the raw response body",
    on: "code",
    pattern: /->setBody\s*\(\s*(json_encode|\$this->_?\w*(json|serializer)\w*->serialize)\s*\(|(?<![\w>:$])echo\s+json_encode\s*\(/i,
    path: /\/Controller\//,
    explanation: "A raw body keeps the default text/html Content-Type, so a browser can render the JSON as HTML (reflected XSS) and the response skips Magento's JSON result handling.",
    recommendation: "Return Magento\\Framework\\Controller\\Result\\JsonFactory::create()->setData($data), which sets Content-Type: application/json.",
    manual: true,
    kinds: PHP
  },
  // ---- SEC-SQLI ----
  {
    id: "MAGENTO.SQL.EXPR_VARIABLE",
    severity: "high",
    confidence: "low",
    title: "Zend_Db_Expr / Sql\\Expression built from a variable",
    on: "code",
    pattern: /new\s+\\?(?:[\w\\]*\\)?(?:Zend_Db_Expr|Expression)\s*\(\s*(?:\$(?!this->|connection\b|select\b)\w+\s*\)|[^;]*?['"]\s*\.\s*\$(?!this->|connection\b|select\b|table\w*\b|alias\b|\w*Table\b|\w*Alias\b|field\b)\w+|"[^"]*\{?\$(?!this->|table|alias)\w)/,
    notPath: TEST_PATH,
    explanation: "Expressions are inserted into SQL verbatim; if any part comes from a request, an import file or user-written data it is SQL injection.",
    recommendation: "Keep expressions constant, bind values with quoteInto()/placeholders, and whitelist identifiers before quoteIdentifier().",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.SQL.IN_IMPLODE",
    severity: "high",
    confidence: "medium",
    title: "IN (...) list built by string concatenation",
    on: "code",
    pattern: /(?<!\w)IN\s*\(\s*['"]\s*\.\s*(implode|join)\s*\(|(?<!\w)IN\s*\(\s*\{?\$\w+\}?\s*\)|(?<!\w)IN\s*\(\s*['"]\s*\.\s*\$\w+/,
    notPath: TEST_PATH,
    explanation: "Concatenated IN lists are injectable when any element is not an integer.",
    recommendation: "Cast the values to int and bind the array: ->where('id IN (?)', array_map('intval', $ids)).",
    manual: true,
    kinds: PHP_TPL
  },
  // ---- SEC-CSRF / SEC-AUTHZ ----
  {
    id: "MAGENTO.CONTROLLER.FORM_KEY_OVERRIDE",
    severity: "high",
    confidence: "high",
    title: "Controller overrides _validateFormKey()",
    pattern: /function\s+_validateFormKey\s*\(/,
    explanation: "Overriding the form key check is a common way CSRF protection gets weakened or switched off for an action.",
    recommendation: "Remove the override; for webhooks implement CsrfAwareActionInterface and verify a signature instead.",
    kinds: PHP
  },
  {
    id: "MAGENTO.CONTROLLER.ADMIN_RESOURCE_GENERIC",
    severity: "high",
    confidence: "high",
    title: "Admin controller allows every admin user (Magento_Backend::admin or _isAllowed() returns true)",
    on: "code",
    multiline: true,
    pattern: /const\s+ADMIN_RESOURCE\s*=\s*['"]Magento_Backend::admin['"]|function\s+_isAllowed\s*\(\s*\)\s*(:\s*bool\s*)?\{\s*return\s+true\s*;/,
    path: /\/Controller\/Adminhtml\//,
    notPath: /\/Magento\/Backend\//,
    explanation: "Magento_Backend::admin is granted to every admin role, so restricted roles can reach the action.",
    recommendation: "Define a specific resource in etc/acl.xml and set ADMIN_RESOURCE to it (one per action group: view, save, delete, export).",
    kinds: PHP
  },
  {
    id: "MAGENTO.SECURITY.CUSTOMER_ID_FROM_INPUT",
    severity: "high",
    confidence: "medium",
    title: "Customer ID taken from the request or API arguments",
    on: "code",
    pattern: /get(Param|Post|PostValue|Query)\s*\(\s*['"](customer_?id|customerId)['"]|\$args\s*\[\s*['"](customer_?id|customerId)['"]\s*\]|\$(data|params|post|input|requestData)\s*\[\s*['"](customer_id|customerId)['"]\s*\]/i,
    notPath: /\/(Adminhtml|adminhtml|Test|Setup)\//,
    explanation: "On the storefront and in customer APIs the customer is whoever the session or token says; a customer ID from input lets one customer act on another's data (IDOR).",
    recommendation: "Read the ID from the customer session, $context->getUserId() (GraphQL) or a webapi.xml %customer_id% forced parameter.",
    manual: true,
    kinds: PHP
  },
  // ---- SEC-INPUT ----
  {
    id: "MAGENTO.SEC.REDOS",
    severity: "medium",
    confidence: "medium",
    title: "Regular expression with nested quantifiers (ReDoS)",
    on: "code",
    pattern: /\bpreg_\w+\s*\(\s*(['"])(?:(?!\1).)*?\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/,
    notPath: TEST_PATH,
    explanation: "Patterns such as (a+)+ or (\\w*)* backtrack exponentially on crafted input and can hang a PHP worker.",
    recommendation: "Remove the nested quantifier (use atomic groups or possessive quantifiers), limit the input length first and check preg_last_error().",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.SEC.TRUSTED_HEADER",
    severity: "medium",
    confidence: "medium",
    title: "Client-controlled header read directly (X-Forwarded-For, Host, Referer)",
    on: "code",
    pattern: /HTTP_X_FORWARDED_FOR|HTTP_X_REAL_IP|HTTP_CLIENT_IP|HTTP_X_CLUSTER_CLIENT_IP|getHeader\s*\(\s*['"](X-Forwarded-For|X-Real-IP|Client-IP|X-Forwarded-Host|Referer)['"]|getServer\s*\(\s*['"](HTTP_HOST|HTTP_REFERER|HTTP_X_FORWARDED_HOST)['"]/i,
    notPath: /\/Test\/|\/HTTP\/PhpEnvironment\/RemoteAddress\.php$/,
    explanation: "Any client can send these headers; using them for rate limits, IP allow-lists, fraud checks or building URLs lets attackers bypass or poison them.",
    recommendation: "Use Magento\\Framework\\HTTP\\PhpEnvironment\\RemoteAddress (with the trusted proxy list configured) and UrlInterface for the store host.",
    manual: true,
    kinds: PHP_TPL
  },
  // ---- SEC-RCE ----
  {
    id: "MAGENTO.SEC.CREATE_FUNCTION",
    severity: "critical",
    confidence: "high",
    title: "create_function() or preg_replace() with the /e modifier",
    on: "code",
    pattern: /(?<![\w>:$])create_function\s*\(|preg_replace\s*\(\s*(['"])([^\w\s\\])(?:(?!\2).)*\2[a-zA-Z]*e[a-zA-Z]*\1/,
    explanation: "Both evaluate strings as PHP code (and were removed from current PHP); any input that reaches them is remote code execution.",
    recommendation: "Use a closure or preg_replace_callback().",
    kinds: PHP_TPL
  },
  // ---- SEC-FILE ----
  {
    id: "MAGENTO.SEC.UPLOAD_DANGEROUS_EXT",
    severity: "critical",
    confidence: "high",
    title: "Upload allow-list contains an executable or active-content extension",
    on: "code",
    multiline: true,
    pattern: /setAllowedExtensions\s*\(\s*(\[|array\s*\()[^\])]*['"](php\d?|phtml|phar|pht|phps|shtml|htaccess|svgz?|x?html?|js|exe|sh|cgi|pl|py|asp|aspx|jsp)['"]/i,
    explanation: "Uploaded PHP, PHAR, .htaccess, HTML, SVG or JS files can be executed by the web server or run script in the store's origin.",
    recommendation: "Allow only the needed passive types (jpg, jpeg, png, gif, webp, pdf, csv…); sanitize SVG before accepting it.",
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.ARCHIVE_EXTRACT",
    severity: "medium",
    confidence: "medium",
    title: "Archive extraction (zip-slip / zip bomb risk)",
    pattern: /->\s*extractTo\s*\(|new\s+\\?PharData\s*\(|(?<![\w>:$])zip_open\s*\(|->\s*unpack\s*\(/,
    notPath: TEST_PATH,
    explanation: "Entries named ../../pub/shell.php write outside the target folder, and small archives can expand to gigabytes.",
    recommendation: "Check each entry name (no .., no absolute paths, resolved path inside the target), limit entry count and total uncompressed size, and extract only to var/.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.CSV_NATIVE",
    severity: "low",
    confidence: "medium",
    title: "Native fputcsv() bypasses Magento's CSV formula protection",
    pattern: /(?<![\w>:$])fputcsv\s*\(/,
    notPath: /\/Test\/|\/Filesystem\/Driver\//,
    explanation: "Magento's Filesystem driver filePutCsv() prefixes cells starting with =, + or - so spreadsheets do not run them as formulas; native fputcsv() writes them as is (CSV/formula injection).",
    recommendation: "Write through WriteInterface::writeCsv() / filePutCsv(), and also neutralise cells starting with @ (prefix with ').",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.RAW_FILE_OUTPUT",
    severity: "medium",
    confidence: "medium",
    title: "Controller streams a file with readfile()/fpassthru()",
    pattern: /(?<![\w>:$])(readfile|fpassthru)\s*\(/,
    path: /\/Controller\//,
    explanation: "Raw output skips Content-Type/Content-Disposition handling and access checks done by Magento's file response.",
    recommendation: "Return Magento\\Framework\\App\\Response\\Http\\FileFactory::create() with the file under var/ and Content-Disposition: attachment, after an authorization check.",
    manual: true,
    kinds: PHP
  },
  // ---- SEC-CRYPTO ----
  {
    id: "MAGENTO.SEC.CUSTOM_CRYPTO",
    severity: "medium",
    confidence: "medium",
    title: "Custom encryption instead of EncryptorInterface",
    pattern: /(?<![\w>:$])(openssl_(encrypt|decrypt|public_encrypt|private_decrypt)|sodium_crypto_secretbox(_open)?)\s*\(/,
    notPath: /\/Test\/|\/Encryption\//,
    explanation: "Hand-rolled encryption usually ends with hard-coded keys or IVs, weak modes and keys that are not rotated with the store's crypt key.",
    recommendation: "Use Magento\\Framework\\Encryption\\EncryptorInterface::encrypt()/decrypt(), which uses the crypt key from env.php and supports key rotation.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.TIMING_UNSAFE_COMPARE",
    severity: "medium",
    confidence: "medium",
    title: "Secret, token or signature compared with == / ===",
    pattern: /\$[\w>-]*(token|signature|hmac|secret|digest|nonce|api_?key)\w*\s*(===|!==|==|!=)\s*\$|\$[\w>-]+\s*(===|!==|==|!=)\s*\$[\w>-]*(signature|hmac|digest)\b|(?<![\w>:$])strcmp\s*\([^;]*(signature|hmac|token|secret)/i,
    notPath: TEST_PATH,
    explanation: "String comparison stops at the first different byte, so response times leak how much of a signature or token is right.",
    recommendation: "Compare secrets with hash_equals($known, $given).",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.TLS_VERIFY_DISABLED",
    severity: "high",
    confidence: "high",
    title: "TLS certificate verification disabled",
    on: "code",
    pattern: /CURLOPT_SSL_VERIFYPEER\s*(=>|,)\s*(false|0)\b|CURLOPT_SSL_VERIFYHOST\s*(=>|,)\s*(false|0)\b|['"]verify['"]\s*=>\s*false|['"]verify_peer(_name)?['"]\s*=>\s*false|['"]sslverify(peer|host)?['"]\s*=>\s*(false|0)\b/i,
    notPath: TEST_PATH,
    explanation: "Without certificate checks anyone on the network path can read and change API calls, including payment and credential traffic.",
    recommendation: "Keep verification on; fix the CA bundle instead of disabling it.",
    kinds: PHP
  },
  // ---- SEC-SESS ----
  {
    id: "MAGENTO.SEC.COOKIE_INSECURE",
    severity: "medium",
    confidence: "medium",
    title: "Cookie made readable by JavaScript or sent over HTTP",
    on: "code",
    pattern: /->\s*setHttpOnly\s*\(\s*false\s*\)|->\s*setSecure\s*\(\s*false\s*\)|setPublicCookie\s*\(\s*['"][^'"]*(token|auth|sess|secret|key|password)[^'"]*['"]/i,
    notPath: TEST_PATH,
    explanation: "Public cookie metadata is readable by JavaScript; an auth or session-like cookie stored that way can be stolen through any XSS.",
    recommendation: "Use CookieMetadataFactory::createSensitiveCookieMetadata() (HttpOnly) for anything secret, set Secure on HTTPS stores and set SameSite/path/duration explicitly.",
    manual: true,
    kinds: PHP
  },
  // ---- SEC-PAY ----
  {
    id: "MAGENTO.SEC.CARD_DATA_STORED",
    severity: "critical",
    confidence: "medium",
    title: "Card number / CVV stored on the payment, quote or order",
    on: "code",
    pattern: /setAdditionalInformation\s*\(\s*['"](cc_number|cc_num|card_number|cardnumber|cc_cid|cvv2?|cvc|cid|pan|track_?data)['"]|->\s*setCcCid\s*\(|setData\s*\(\s*['"](cc_cid|cc_number|cvv)['"]|['"](cc_number|cc_cid|cvv|card_number)['"]\s*=>\s*\$/i,
    notPath: /\/Test\/|\/Magento\/Payment\/|module-payment\//,
    explanation: "PCI DSS forbids storing CVV and track data and requires PAN to be protected; additional_information is saved in plain JSON in sales_order_payment and quote_payment.",
    recommendation: "Use the gateway's tokenization or hosted fields and keep only the token, last 4 digits and card type.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.CUSTOM_PRICE",
    severity: "medium",
    confidence: "medium",
    title: "setCustomPrice()/setOriginalCustomPrice() outside admin code",
    pattern: /->\s*set(Original)?CustomPrice\s*\(/,
    path: /\/(Controller|Resolver|Observer|Plugin)\//,
    notPath: /\/(Adminhtml|adminhtml|Test|Setup)\//,
    explanation: "A custom price overrides the catalog price; if the value can be influenced from the storefront, customers can buy at any price.",
    recommendation: "Set custom prices only from trusted server-side logic (admin, B2B negotiated quotes) and never from request or API values.",
    manual: true,
    kinds: PHP
  },
  // ---- SEC-INFO ----
  {
    id: "MAGENTO.SEC.ADMIN_URL_FRONTEND",
    severity: "medium",
    confidence: "medium",
    title: "Admin URL or admin path used in storefront code",
    on: "code",
    pattern: /Magento\\\\?Backend\\\\?Model\\\\?UrlInterface|->\s*getAreaFrontName\s*\(|getUrl\s*\(\s*['"]adminhtml\/|['"]\/?admin(_\w+)?\/(index|dashboard|sales|catalog|customer)\b/,
    notPath: /\/(Adminhtml|adminhtml|Backend|Test|Setup|Console)\/|\/etc\//,
    explanation: "A custom admin path is part of the store's defence; printing or hard-coding it on the storefront tells attackers where to aim brute-force attacks.",
    recommendation: "Keep admin URLs in admin code only; do not render them in storefront HTML, JS or API responses.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.SEC.DEBUG_SCRIPT",
    severity: "high",
    confidence: "high",
    title: "Debug or admin tool script shipped in the web root",
    on: "raw",
    pattern: /\S/,
    once: true,
    path: /^(pub\/)?(adminer[\w.-]*|phpinfo|info|test|debug|shell|cmd|c99|r57|wso|phpmyadmin|dump|backup)\.php$/,
    explanation: "Files such as adminer.php, phpinfo.php or test.php in the web root give attackers database access or environment details.",
    recommendation: "Delete the file from the repository and the server; use CLI tools or a protected environment for debugging.",
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.VERSION_EXPOSED",
    severity: "low",
    confidence: "medium",
    title: "Magento version or platform header exposed",
    on: "code",
    pattern: /[pP]roductMetadata\w*\s*->\s*getVersion\s*\(|X-Powered-By|X-Magento-Version|['"]X-Generator['"]/,
    notPath: /\/(Adminhtml|adminhtml|Test|Setup|Console)\/|\/Magento\/(Version|Framework)\//,
    explanation: "Exact versions let attackers pick known exploits for the installed release.",
    recommendation: "Do not print the version on the storefront or in response headers.",
    manual: true,
    kinds: PHP_TPL
  },
  // ---- SEC-DEP ----
  {
    id: "MAGENTO.SEC.OBFUSCATED_CODE",
    severity: "critical",
    confidence: "high",
    title: "Obfuscated code or remote code loading (backdoor pattern)",
    on: "code",
    pattern: /(?<![\w>:$])(eval|assert)\s*\(\s*(base64_decode|gzinflate|gzuncompress|gzdecode|str_rot13|strrev|hex2bin|rawurldecode|urldecode|convert_uudecode)\s*\(|(gzinflate|gzuncompress|gzdecode|str_rot13)\s*\(\s*base64_decode\s*\(|base64_decode\s*\(\s*['"][A-Za-z0-9+/=]{300,}|(\\x[0-9a-fA-F]{2}){20,}|(?<![\w>:$])(include|require)(_once)?\s*\(?\s*['"](https?|ftp|data|php):/,
    notPath: TEST_PATH,
    explanation: "Encoded payloads passed to eval and code included from URLs are the usual shape of Magento skimmers and backdoors.",
    recommendation: "Remove the code, find how it got there and treat the installation as compromised until checked.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.SEC.PATCH_ADMIN_USER",
    severity: "high",
    confidence: "medium",
    title: "Setup patch creates admin users or changes passwords",
    on: "code",
    pattern: /Magento\\\\?User\\\\?Model\\\\?User(Factory)?\b|\bUserFactory\b|['"]admin_user['"]|->\s*setPassword\s*\(|createAdminAccount|AdminAccountFactory|['"]authorization_role['"]/,
    path: /\/Setup\//,
    notPath: /\/Test\/|\/Magento\/(User|Setup|Integration)\//,
    explanation: "A patch that adds an admin user or resets a password runs silently on every environment it is deployed to; it is a common backdoor.",
    recommendation: "Create admin users with bin/magento admin:user:create per environment; never ship credentials in patches.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.SECURITY_CONFIG_CHANGED",
    severity: "high",
    confidence: "medium",
    title: "Code changes admin security, 2FA, CAPTCHA or secure-URL configuration",
    on: "code",
    pattern: /(saveConfig|configWriter\w*\s*->\s*save|->\s*setValue|->\s*setDataByPath|->\s*setPath)\s*\([^;]*['"](twofactorauth\/[\w/]*|admin\/security\/[\w/]*|admin\/captcha\/enable|customer\/captcha\/enable|web\/secure\/use_in_(frontend|adminhtml)|admin\/url\/use_custom(_path)?|csp\/mode\/[\w/]*)['"]|module:disable[^;'"]*TwoFactorAuth|['"]Magento_TwoFactorAuth['"]\s*=>\s*0/,
    notPath: /\/Test\/|\/Magento\/(TwoFactorAuth|Security|Captcha|Csp|Config|Backend)\//,
    explanation: "Turning off 2FA, CAPTCHA, admin lockout or HTTPS from module code weakens every store that installs the module, without the merchant noticing.",
    recommendation: "Leave security settings to the merchant; document recommended values instead of writing them.",
    manual: true,
    kinds: PHP
  },
  // ---- SEC-MISC ----
  {
    id: "MAGENTO.SEC.NATIVE_MAIL",
    severity: "medium",
    confidence: "high",
    title: "Native mail() instead of TransportBuilder",
    pattern: /(?<![\w>:$\\])(?<!function\s+)mail\s*\(/,
    notPath: TEST_PATH,
    explanation: "mail() takes raw headers, so a name or subject containing CR/LF injects extra headers or recipients; it also bypasses Magento's mail settings.",
    recommendation: "Send with Magento\\Framework\\Mail\\Template\\TransportBuilder and strip CR/LF from names and subjects taken from input.",
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.FRAME_OPTIONS",
    severity: "medium",
    confidence: "high",
    title: "X-Frame-Options removed or weakened",
    on: "code",
    pattern: /X-Frame-Options['"]\s*,\s*['"](ALLOWALL|ALLOW-FROM)|(clearHeader|header_remove|unsetHeader|removeHeader)\s*\(\s*['"]X-Frame-Options|frame-ancestors\s+\*|X-Frame-Options:\s*(ALLOWALL|ALLOW-FROM)/i,
    notPath: TEST_PATH,
    explanation: "Without frame protection the store, checkout or admin can be embedded in a hostile page (clickjacking).",
    recommendation: "Keep Magento's X-Frame-Options (SAMEORIGIN by default); allow specific origins with CSP frame-ancestors only where needed.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.SEC.CORS_WILDCARD",
    severity: "high",
    confidence: "high",
    title: "CORS allows any origin",
    on: "code",
    pattern: /Access-Control-Allow-Origin['"]\s*,\s*(['"]\*['"]|\$)|Access-Control-Allow-Origin:\s*(\*|['"]\s*\.\s*\$)/i,
    notPath: TEST_PATH,
    explanation: "A wildcard or reflected Origin lets any site call the endpoint from a visitor's browser; with credentials it can read their data.",
    recommendation: "Allow a fixed list of origins and never combine a reflected origin with Access-Control-Allow-Credentials: true.",
    manual: true,
    kinds: PHP_TPL
  }
]);

const R = ruleMap([
  {
    id: "MAGENTO.SQL.REQUEST_IDENTIFIER",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Request value used as a column, sort field/direction or raw SQL clause",
    explanation: "Identifiers and clauses cannot be bound as values; a request parameter passed as a sort field, filter field, group, having or join condition is SQL injection.",
    recommendation: "Map the input to a whitelist of allowed columns and directions (ASC/DESC), then use quoteIdentifier().",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.SQL.LIKE_UNESCAPED",
    category: "security",
    severity: "low",
    confidence: "medium",
    title: "LIKE filter with input that is not escaped for % and _",
    explanation: "User-supplied % and _ act as wildcards: searches match everything, and leading wildcards force full table scans.",
    recommendation: "Escape the term with Magento\\Framework\\DB\\Helper::escapeLikeValue() (or addLikeEscape()) before adding wildcards.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.CONTROLLER.GET_STATE_CHANGE",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "GET action changes data",
    explanation: "GET requests carry no form key check, so a link or image tag on another site can trigger the change (CSRF); deletes and mass actions are typical victims.",
    recommendation: "Implement HttpPostActionInterface for actions that save, delete or change state, and submit them with the form key.",
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.GRID_RENDERER_RAW",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Admin grid renderer returns row data without escaping",
    explanation: "Grid values such as customer names, addresses and comments are written by customers; rendering them raw in the admin is stored XSS against admins (full takeover path).",
    recommendation: "Return $this->escapeHtml($row->getData(...)) (or the Escaper) from render().",
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.UPLOAD_NO_ALLOWLIST",
    category: "security",
    severity: "critical",
    confidence: "medium",
    title: "File uploader without setAllowedExtensions()",
    explanation: "Without an extension allow-list any file type, including PHP, can be uploaded.",
    recommendation: "Call setAllowedExtensions([...]) with passive types only, setAllowRenameFiles(true) and setFilesDispersion() as needed.",
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.UPLOAD_NO_CONTENT_CHECK",
    category: "security",
    severity: "low",
    confidence: "low",
    title: "Upload checks the extension only (no MIME/content validation)",
    explanation: "The extension alone does not prove the content; a polyglot file can pass an image extension check.",
    recommendation: "Also check the MIME type (Uploader::checkMimeType()) and validate images with the image adapter (validateUploadFile()) before saving.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.WEBHOOK_NO_SIGNATURE",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "CSRF disabled without verifying a signature",
    explanation: "With validateForCsrf() returning true anyone can post to the action; for webhooks and payment callbacks only a verified signature proves the sender.",
    recommendation: "Verify an HMAC (hash_hmac + hash_equals) or the provider's signature, with a timestamp tolerance and replay protection, before acting.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.SECRET_IN_FRONTEND",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Secret-looking key sent to the browser (customer-data, checkout config or JS config)",
    explanation: "customer-data sections, checkout config providers and JS layouts are delivered to the browser; secrets there are public.",
    recommendation: "Send only public values (publishable keys, client IDs); call the third party server-side for anything that needs the secret.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SECURITY.LOGIN_CHECK",
    category: "security",
    severity: "medium",
    confidence: "low",
    title: "Storefront controller uses the customer without a login check",
    explanation: "Without a login check a guest reaches the action with an empty customer, which often leaks data or fails open.",
    recommendation: "Check CustomerSession::isLoggedIn() / authenticate() and redirect to login (or return 403), or extend an account controller covered by Magento's account plugin.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.PRIVATE_FILE_IN_PUB",
    category: "security",
    severity: "medium",
    confidence: "low",
    title: "Private-looking files written to pub/media",
    explanation: "Everything in pub/media is public by URL; invoices, exports and documents stored there can be downloaded by anyone who guesses the path.",
    recommendation: "Store private files under var/ and serve them through a controller that checks access and uses FileFactory.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.DYNAMIC_CALL",
    category: "security",
    severity: "critical",
    confidence: "medium",
    title: "Class or method chosen from request data",
    explanation: "Creating classes or calling methods named by input lets attackers reach any class in the code base (object injection / RCE gadgets).",
    recommendation: "Map input to a fixed whitelist of classes or methods.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.TEMPLATE_FILTER_INPUT",
    category: "security",
    severity: "critical",
    confidence: "medium",
    title: "User input processed by the CMS/email template filter",
    explanation: "Template directives such as {{block}}, {{var}} and {{config}} in input are executed; this class of bug caused several critical Magento CVEs.",
    recommendation: "Never pass request, API or customer-written data to Filter\\Template, the email filter or the CMS filter; escape it as plain text instead.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.LAYOUT_FROM_INPUT",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Layout handle, layout update or template chosen from input",
    explanation: "Input that picks layout handles, XML updates or templates can render arbitrary blocks or include unexpected files.",
    recommendation: "Map input to a fixed list of handles/templates; never add XML updates built from input.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.LOG_INJECTION",
    category: "security",
    severity: "low",
    confidence: "medium",
    title: "Request value written to the log without removing line breaks",
    explanation: "Magento's log handler keeps line breaks in messages (LineFormatter with inline line breaks allowed), so CR/LF in input can forge log entries.",
    recommendation: "Strip \\r and \\n from user values (or log them as context arrays) before logging.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.MAIL_HEADER_INPUT",
    category: "security",
    severity: "medium",
    confidence: "low",
    title: "Email sender, recipient or subject taken from input",
    explanation: "Names, addresses and subjects from input can carry CR/LF header injection or turn the store into a spam relay.",
    recommendation: "Validate addresses with the EmailAddress validator, strip CR/LF from names and subjects, and send through TransportBuilder.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.REGEX_FROM_INPUT",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Regular expression built from input without preg_quote()",
    explanation: "Input inside a pattern can change its meaning or add catastrophic backtracking (ReDoS).",
    recommendation: "Escape input with preg_quote($value, '/') before inserting it into a pattern.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SEC.CLIENT_PRICE",
    category: "security",
    severity: "critical",
    confidence: "medium",
    title: "Price, discount, total or shipping amount set from client input",
    explanation: "Amounts sent by the browser or an API client can be changed at will; the store must calculate them server-side.",
    recommendation: "Recalculate prices, discounts, shipping and tax from catalog, rules and carriers; accept only IDs and quantities from input.",
    manual: true,
    kinds: PHP
  }
]);

/** Expression read from a request, API arguments or raw input. */
const REQ_SRC = /->\s*get(Param|Params|Post|PostValue|Query|Cookie|Header|Server)\s*\(|[rR]equest(\(\))?\s*->\s*getContent\s*\(|\$args\s*\[|\$_(GET|POST|REQUEST|COOKIE|SERVER|FILES)\b/;

/** Argument list of the call whose "(" is at `open`; returns the args and the end index. */
function callArgs(code: string, open: number): { args: string[]; end: number } {
  const args: string[] = [];
  let depth = 0;
  let cur = "";
  for (let i = open; i < code.length; i++) {
    const c = code[i];
    if (c === "(" || c === "[" || c === "{") {
      depth++;
      if (depth === 1 && c === "(") continue;
    } else if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0) {
        args.push(cur);
        return { args, end: i };
      }
    } else if (c === "," && depth === 1) {
      args.push(cur);
      cur = "";
      continue;
    } else if (c === ";" && depth <= 1) break;
    cur += c;
  }
  args.push(cur);
  return { args, end: code.length };
}

/** Variables assigned (anywhere in the file) from request data. */
function taintedVars(bare: string): Set<string> {
  const out = new Set<string>();
  for (const m of bare.matchAll(/\$(\w+)\s*=(?!=)\s*([^;]*);/g)) if (REQ_SRC.test(m[2])) out.add(m[1]);
  // foreach ($request->getParams() as $k => $v)
  for (const m of bare.matchAll(/foreach\s*\(([^)]*)\bas\s+\$(\w+)(\s*=>\s*\$(\w+))?/g)) {
    if (!REQ_SRC.test(m[1])) continue;
    out.add(m[2]);
    if (m[4]) out.add(m[4]);
  }
  return out;
}

export function securityPhpChecks(s: PhpScan): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const { bare, starts, isTest, at, seen, fns, classDecl, path } = s;
  if (isTest || TEST_PATH.test(path)) return out;
  const code = s.t.code;
  const push = (rule: RuleMeta, index: number, extra?: Partial<ReviewFinding>) => {
    const line = lineOf(starts, index);
    const key = `${rule.id}:${line}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(makeFinding(rule, line, at(line), extra));
  };

  // ---- Taint-based checks (request data flowing into dangerous sinks) ----
  const vars = taintedVars(bare);
  const hasTaint = vars.size > 0 || REQ_SRC.test(bare);
  if (hasTaint) {
    const varRe = vars.size ? new RegExp(`\\$(${[...vars].join("|")})\\b(?!\\s*=[^=>])`) : null;
    const tainted = (expr: string) => REQ_SRC.test(expr) || (!!varRe && varRe.test(expr));
    const whitelisted = (expr: string) => {
      const v = /\$(\w+)/.exec(expr)?.[1];
      if (!v) return false;
      return new RegExp(`in_array\\s*\\(\\s*\\$${v}\\b|array_key_exists\\s*\\(\\s*\\$${v}\\b|isset\\s*\\(\\s*\\$\\w+\\[\\s*\\$${v}\\s*\\]|match\\s*\\(\\s*\\$${v}\\b|quoteIdentifier\\s*\\(\\s*\\$${v}\\b|switch\\s*\\(\\s*\\$${v}\\b`).test(bare);
    };
    const sink = (re: RegExp, check: (args: string[], name: string) => boolean, rule: RuleMeta, title?: (name: string) => string) => {
      for (const m of bare.matchAll(re)) {
        const open = (m.index ?? 0) + m[0].length - 1;
        const { args } = callArgs(bare, open);
        if (check(args, m[1] ?? "")) push(rule, m.index ?? 0, title ? { title: title(m[1] ?? "") } : undefined);
      }
    };

    // SQL identifiers / clauses.
    sink(/->\s*(order|setOrder|addOrder|addAttributeToSort|addFieldToFilter|addAttributeToFilter|group|unshiftOrder)\s*\(/g, a => tainted(a[0] ?? "") && !whitelisted(a[0] ?? ""), R["MAGENTO.SQL.REQUEST_IDENTIFIER"], n => `Request value used as the field/sort of ${n}()`);
    sink(/->\s*(having|joinLeft|joinInner|joinRight|join|columns)\s*\(/g, a => a.some(x => tainted(x) && !whitelisted(x)), R["MAGENTO.SQL.REQUEST_IDENTIFIER"], n => `Request value inside a raw ${n}() clause`);
    // Prices and totals.
    if (!ADMIN_PATH.test(path)) sink(/->\s*(setPrice|setBasePrice|setCustomPrice|setOriginalCustomPrice|setDiscountAmount|setBaseDiscountAmount|setGrandTotal|setBaseGrandTotal|setSubtotal|setBaseSubtotal|setShippingAmount|setBaseShippingAmount|setTaxAmount|setBaseTaxAmount|setRowTotal|setPriceInclTax)\s*\(/g, a => tainted(a[0] ?? ""), R["MAGENTO.SEC.CLIENT_PRICE"], n => `${n}() set from request/API input`);
    // Dynamic classes and methods.
    sink(/(?:objectManager|_objectManager|ObjectManager::getInstance\(\))\s*->\s*(create|get)\s*\(/gi, a => tainted(a[0] ?? ""), R["MAGENTO.SEC.DYNAMIC_CALL"], n => `ObjectManager::${n}() with a class name from input`);
    sink(/(?<![\w>:$])(call_user_func|call_user_func_array|forward_static_call)\s*\(/g, a => tainted(a[0] ?? ""), R["MAGENTO.SEC.DYNAMIC_CALL"], n => `${n}() with a callable from input`);
    for (const m of bare.matchAll(/new\s+\$(\w+)\s*\(|->\s*\$(\w+)\s*\(|::\s*\$(\w+)\s*\(/g)) {
      const v = m[1] ?? m[2] ?? m[3];
      if (vars.has(v) && !whitelisted(`$${v}`)) push(R["MAGENTO.SEC.DYNAMIC_CALL"], m.index ?? 0, { title: `Class or method $${v} comes from input` });
    }
    // Template filter.
    if (/FilterProvider|Template\\Filter|Filter\\Template|getPageFilter|getBlockFilter|templateFilter|templateProcessor|cmsFilter/i.test(code)) {
      sink(/->\s*(filter|setTemplateText)\s*\(/g, a => tainted(a[0] ?? ""), R["MAGENTO.SEC.TEMPLATE_FILTER_INPUT"], n => `${n}() runs template directives on input`);
    }
    // Layout and templates.
    sink(/->\s*(addHandle|addUpdate|addPageLayoutHandles|setTemplate|createBlock)\s*\(/g, a => tainted(a[0] ?? "") && !whitelisted(a[0] ?? ""), R["MAGENTO.SEC.LAYOUT_FROM_INPUT"], n => `${n}() with a value from input`);
    // Logs.
    sink(/\$(?:this->)?_?logger\w*\s*->\s*(debug|info|notice|warning|error|critical|alert|emergency|log)\s*\(/gi, a => tainted(a[0] ?? "") && !/str_replace|preg_replace|addslashes|json_encode/.test(a[0] ?? ""), R["MAGENTO.SEC.LOG_INJECTION"]);
    // Mail headers.
    sink(/->\s*(setFrom|setFromByScope|setReplyTo|addTo|addCc|addBcc|setSubject)\s*\(/g, a => a.some(x => tainted(x)), R["MAGENTO.SEC.MAIL_HEADER_INPUT"], n => `${n}() with a value from input`);
    // Regex from input.
    sink(/(?<![\w>:$])preg_(match|match_all|replace|replace_callback|split|grep)\s*\(/g, a => tainted(a[0] ?? "") && !/preg_quote/.test(a[0] ?? ""), R["MAGENTO.SEC.REGEX_FROM_INPUT"]);
  }

  // ---- LIKE with input and no escaping ----
  if (!/escapeLikeValue|addLikeEscape/.test(code)) {
    for (const m of code.matchAll(/['"]like['"]\s*=>\s*(['"]%?['"]\s*\.\s*)?\$\w+|LIKE\s*\?['"]\s*,\s*['"]%['"]\s*\.\s*\$|['"]%['"]\s*\.\s*\$\w+\s*\.\s*['"]%['"]/gi)) {
      push(R["MAGENTO.SQL.LIKE_UNESCAPED"], m.index ?? 0);
      break;
    }
  }

  // ---- Uploads ----
  const uploader = bare.search(/[uU]ploaderFactory\s*->\s*create\s*\(|new\s+\\?(?:[\w\\]*\\)?Uploader\s*\(/);
  if (uploader >= 0 && !/\bclass\s+\w*Uploader\b/.test(bare)) {
    if (!/setAllowedExtensions\s*\(/.test(bare)) push(R["MAGENTO.SEC.UPLOAD_NO_ALLOWLIST"], uploader);
    else if (!/checkMimeType|addValidateCallback|validateUploadFile|setAllowedMimeTypes|isValidImage|getimagesize|mime_content_type|finfo_/i.test(bare)) push(R["MAGENTO.SEC.UPLOAD_NO_CONTENT_CHECK"], uploader);
  }

  // ---- Private files in pub/media ----
  const pubDir = bare.search(/getDirectoryWrite\s*\(\s*\\?(?:[\w\\]*\\)?DirectoryList::(MEDIA|PUB)\s*\)/);
  if (pubDir >= 0 && /['"][^'"\n]*(invoice|creditmemo|private|backup|\.sql)[^'"\n]*['"]/i.test(code)) push(R["MAGENTO.SEC.PRIVATE_FILE_IN_PUB"], pubDir);

  if (!classDecl) return out;

  // ---- Controllers ----
  if (/\/Controller\//.test(path)) {
    const implGet = /\bimplements\b[^{]*\bHttpGetActionInterface\b/.test(bare);
    const implPost = /\bimplements\b[^{]*\bHttp(Post|Put|Delete|Patch)ActionInterface\b/.test(bare);
    if (implGet && !implPost) {
      const exec = fns.find(f => f.name === "execute");
      const body = exec ? bare.slice(exec.open, exec.close) : "";
      const w = body.search(/->\s*(save|delete|deleteById|cancel|place|submit|setStatus|massDelete|remove|unsubscribe|subscribe)\s*\(/);
      const name = /class\s+(\w+)/.exec(bare)?.[1] ?? "";
      if (exec && w >= 0) push(R["MAGENTO.CONTROLLER.GET_STATE_CHANGE"], exec.open + w);
      else if (/^(Delete|Mass\w+|Remove|Save|Cancel)$/.test(name)) push(R["MAGENTO.CONTROLLER.GET_STATE_CHANGE"], classDecl.index, { title: `${name} action accepts GET` });
    }
    const csrf = /function\s+validateForCsrf\s*\([^)]*\)\s*:\s*\??bool\s*\{\s*return\s+true\s*;/.exec(bare);
    if (csrf && !/hash_hmac|hash_equals|openssl_verify|sodium_crypto_sign_verify|verifySignature|validateSignature|isValidSignature|checkSignature|verifyWebhook|Signature\w*->\s*(verify|validate)/i.test(bare)) push(R["MAGENTO.SEC.WEBHOOK_NO_SIGNATURE"], csrf.index);
    if (!ADMIN_PATH.test(path)) {
      const uses = bare.search(/[cC]ustomerSession\w*\s*->\s*(getCustomerId|getCustomer|getCustomerData|getId)\s*\(|_customerSession\s*->\s*(getCustomerId|getCustomer)\s*\(/);
      if (uses >= 0 && !/isLoggedIn\s*\(|authenticate\s*\(|AccountInterface|getLoginUrl|redirectIfNotLoggedIn|function\s+dispatch\s*\(|function\s+_preDispatch|setNoCacheHeaders|ForbiddenException|NotFoundException/.test(bare)) push(R["MAGENTO.SECURITY.LOGIN_CHECK"], uses);
    }
  }

  // ---- Admin grid renderers ----
  if (/\bextends\s+\\?(?:[\w\\]*\\)?AbstractRenderer\b/.test(bare)) {
    const render = fns.find(f => f.name === "render" || f.name === "_getValue");
    if (render) {
      const body = bare.slice(render.open, render.close);
      const ret = body.search(/return\s+[^;]*\$row\s*->\s*get/);
      if (ret >= 0 && !/escape\w*\s*\(|strip_tags|\(int\)|\(float\)|formatPrice|formatDate|number_format/.test(body)) push(R["MAGENTO.SEC.GRID_RENDERER_RAW"], render.open + ret);
    }
  }

  // ---- Secrets sent to the browser ----
  const frontendCfg = /\bimplements\b[^{]*\b(SectionSourceInterface|ConfigProviderInterface)\b/.test(bare) || fns.some(f => /^(getJsLayout|getJsonConfig|getJsConfig|getWidgetConfig|getConfig)$/.test(f.name) && /\/(Block|ViewModel|CustomerData|Model\/Ui|Model\/.*ConfigProvider)/.test(path));
  if (frontendCfg) {
    for (const m of code.matchAll(/['"](\w*(secret|password|passwd|private_?key|api_?key|access_?token|auth_?token|merchant_?key|signing_?key)\w*)['"]\s*=>/gi)) {
      if (/public|publishable|client_?id|site_?key|form_?key|_label|_title|_url|_path|_enabled|_active/i.test(m[1])) continue;
      push(R["MAGENTO.SEC.SECRET_IN_FRONTEND"], m.index ?? 0, { title: `'${m[1]}' sent to the browser` });
    }
  }
  return out;
}
