/**
 * PHP (and the PHP part of PHTML) review rules: coding standards, Magento
 * architecture and DI, security, performance, logging,
 * plugins / observers / controllers / resolvers, MSI and checkout.
 *
 * Rules are deterministic heuristics. Context-dependent ones are marked
 * `manual` so the report says "(verify manually)".
 *
 * Database rules live in src/topics/database/php-rules.ts and run through the
 * topic hooks (PHP_TOPIC_PATTERN_RULES / PHP_TOPIC_HOOKS).
 */
import { functionBlocks, inRanges, lineOf, loopRanges, mask, matchBracket, maxDepth } from "./source.js";
import { runPatternRules, texts, type PatternRule, type Texts } from "./rule-engine.js";
import { defineRules, makeFinding, ruleMap, type FileContext, type ReviewFinding, type RuleMeta } from "./types.js";
import type { PhpScan } from "./topic-hooks.js";
import { PHP_TOPIC_HOOKS, PHP_TOPIC_PATTERN_RULES } from "../topics/analyzers.js";

export type { ReviewFinding } from "./types.js";

const PHP: RuleMeta["kinds"] = ["php"];
const PHP_TPL: RuleMeta["kinds"] = ["php", "phtml"];

export const TEST_PATH = /(^|\/)(Test|Tests|tests|dev\/tests)\//;

/** Line/pattern based PHP rules. */
const patternRules: PatternRule[] = defineRules<PatternRule>([
  // --- 1. Coding standards & debug code -------------------------------------------------
  {
    id: "PHP.DEBUG.OUTPUT",
    category: "code-quality",
    severity: "medium",
    confidence: "high",
    title: "Debug output or process termination detected",
    pattern: /\b(var_dump|print_r|var_export|debug_zval_dump|debug_print_backtrace|xdebug_break|dd|dump)\s*\(|\b(die|exit)\s*(\(|;)/,
    exclude: /print_r\s*\([^;]*,\s*true\s*\)|var_export\s*\([^;]*,\s*true\s*\)|->dump\s*\(/,
    explanation: "Debug output or forced termination may leak information or interrupt application execution.",
    recommendation: "Remove debugging statements and use an appropriate logger or exception flow.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.ECHO.OUTPUT",
    category: "code-quality",
    severity: "medium",
    confidence: "medium",
    title: "Direct output (echo/print) from a PHP class",
    pattern: /^\s*(echo|print)\b/,
    notPath: /(\/Console\/|\/Command\/|\.phtml$|(^|\/)(bin|setup|dev)\/)/,
    when: (_c, t) => /\b(class|trait)\s+\w+/.test(t.bare),
    explanation: "Classes should return data or use the response object; direct output bypasses layout, caching and headers.",
    recommendation: "Return a Result object (Json/Page/Raw) or render through a template; use OutputInterface in CLI commands.",
    manual: true,
    kinds: PHP
  },
  {
    id: "PHP.DEV.TODO",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "TODO/FIXME or temporary development code marker",
    pattern: /(\/\/|#|\*)\s*(TODO|FIXME|HACK|XXX)\b/,
    on: "raw",
    explanation: "Unfinished or temporary code may ship to production.",
    recommendation: "Resolve the item or track it in the backlog and remove the marker.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.ERROR_SUPPRESSION",
    category: "code-quality",
    severity: "low",
    confidence: "medium",
    title: "Error suppression operator (@) used",
    pattern: /(^|[=(,\s!])@\$?[A-Za-z_][\w:>-]*\s*\(/,
    explanation: "Suppressed warnings hide real failures and make debugging hard.",
    recommendation: "Handle the error condition explicitly or catch the exception.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.GLOBAL_STATE",
    category: "architecture",
    severity: "medium",
    confidence: "high",
    title: "Global state access ($GLOBALS / global keyword)",
    pattern: /\$GLOBALS\b|^\s*global\s+\$/,
    explanation: "Global variables create hidden dependencies and break testability.",
    recommendation: "Inject dependencies through the constructor.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.DEPRECATED_FUNCTION",
    category: "code-quality",
    severity: "medium",
    confidence: "high",
    title: "Deprecated or removed PHP function used",
    pattern:
      /(?<![\w>:$.])(each|create_function|money_format|ereg|eregi|split|mysql_\w+|mcrypt_\w+|utf8_encode|utf8_decode|strftime|gmstrftime|get_magic_quotes_gpc)\s*\(|FILTER_SANITIZE_STRING/,
    explanation: "Deprecated functions emit notices or fatal errors on current PHP versions supported by Magento 2.4.",
    recommendation: "Replace with the supported alternative (e.g. mb_convert_encoding, IntlDateFormatter, htmlspecialchars).",
    kinds: PHP_TPL
  },
  {
    id: "PHP.GOTO",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "goto statement used",
    pattern: /\bgoto\s+\w+\s*;/,
    explanation: "goto makes control flow hard to follow and is disallowed by Magento coding standards.",
    recommendation: "Refactor into loops, early returns or separate methods.",
    kinds: PHP
  },

  // --- 2./3. Architecture and DI ------------------------------------------------------------
  {
    id: "MAGENTO.PHP.OBJECT_MANAGER",
    category: "architecture",
    severity: "medium",
    confidence: "high",
    title: "Direct ObjectManager usage detected",
    pattern: /ObjectManager::getInstance\s*\(|\bObjectManagerInterface\s+\$|->_objectManager\b|\$objectManager\s*->\s*(get|create)\s*\(/,
    notPath: /(Factory|Proxy|Interceptor)\.php$|(^|\/)(Test|Tests|dev\/tests)\//,
    exclude: /^\s*use\s/,
    explanation: "Direct ObjectManager usage can hide dependencies and make code harder to test. Some framework-level or generated-code contexts may be exceptions.",
    recommendation: "Prefer constructor dependency injection or an appropriate Magento factory. Verify whether this occurrence is in an allowed framework context.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PHP.DIRECT_INSTANTIATION",
    category: "architecture",
    severity: "low",
    confidence: "medium",
    title: "Direct instantiation of a Magento model/service with new",
    pattern: /\bnew\s+\\?(Magento\\[\w\\]*\\(Model|Block|Helper|Controller|Api)\\[\w\\]+|\w+(Model|Repository|Collection|Helper|Management|Service))\s*\(/,
    exclude: /Exception|Phrase|DataObject/,
    notPath: TEST_PATH,
    explanation: "Instantiating framework classes with `new` bypasses DI, plugins and preferences.",
    recommendation: "Inject the class or its generated Factory and call create().",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PHP.REGISTRY",
    category: "architecture",
    severity: "low",
    confidence: "high",
    title: "Deprecated Magento\\Framework\\Registry used",
    pattern: /Magento\\Framework\\Registry\b|\bRegistry\s+\$\w+|->(registry|coreRegistry|_coreRegistry)->(register|registry)\(/,
    exclude: /^\s*use\s/,
    explanation: "Registry is deprecated global state and breaks under async/GraphQL contexts.",
    recommendation: "Pass data explicitly, use a request-scoped service or a ViewModel.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PHP.DEPRECATED_MODEL_SAVE",
    category: "architecture",
    severity: "low",
    confidence: "medium",
    title: "Deprecated AbstractModel load()/save()/delete() used",
    pattern: /\$(?!this\b)\w+->(load\(\s*\$[\w>-]+\s*\)|save\(\s*\)|delete\(\s*\))/,
    exclude: /(resource|Resource|repository|Repository|connection|Connection|quote|Quote|cart|Cart|order|Order)\w*->/,
    notPath: TEST_PATH,
    explanation: "Model CRUD methods are deprecated; they skip service-contract plugins and extension attributes.",
    recommendation: "Use the entity repository (service contract) or the resource model with an explicit model.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.CONTROLLER.LEGACY_ACTION",
    category: "architecture",
    severity: "low",
    confidence: "high",
    title: "Controller extends deprecated \\Magento\\Framework\\App\\Action\\Action",
    pattern: /extends\s+\\?(Magento\\Framework\\App\\Action\\)?Action\b(?!\w)/,
    path: /\/Controller\/(?!Adminhtml\/)/,
    explanation: "Inheriting the legacy Action class is deprecated since 2.4 and drags in unneeded dependencies.",
    recommendation: "Implement HttpGetActionInterface / HttpPostActionInterface and inject only what you need.",
    kinds: PHP
  },
  {
    id: "MAGENTO.CONTROLLER.BUSINESS_LOGIC",
    category: "architecture",
    severity: "low",
    confidence: "medium",
    title: "Data access / business logic inside a controller",
    pattern: /->getCollection\s*\(|CollectionFactory->create\s*\(|->getConnection\s*\(|->query\s*\(|->fetch(All|Row|One|Col|Pairs)\s*\(/,
    path: /\/Controller\//,
    explanation: "Controllers should orchestrate request/response only; data access belongs in services or repositories.",
    recommendation: "Move the logic into a service class or repository and call it from the controller.",
    manual: true,
    once: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.BLOCK.BUSINESS_LOGIC",
    category: "architecture",
    severity: "low",
    confidence: "medium",
    title: "Direct SQL / connection / save inside a Block",
    pattern: /->getConnection\s*\(|->query\s*\(|->fetch(All|Row|One|Col|Pairs)\s*\(|->save\s*\(/,
    path: /\/Block\//,
    explanation: "Blocks are presentation objects; persistence logic there is hard to cache and test.",
    recommendation: "Move the logic into a ViewModel, service or repository.",
    manual: true,
    once: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.SETUP.LEGACY_SCRIPTS",
    category: "database",
    severity: "medium",
    confidence: "high",
    title: "Legacy Install/Upgrade Schema/Data script used",
    multiline: true,
    pattern: /implements\s+[^{]*\b(InstallSchemaInterface|UpgradeSchemaInterface|InstallDataInterface|UpgradeDataInterface)\b/,
    explanation: "Versioned setup scripts are superseded by declarative schema and data/schema patches.",
    recommendation: "Move schema to etc/db_schema.xml (+ whitelist) and data changes to Setup/Patch/Data patches.",
    kinds: PHP
  },
  {
    id: "MAGENTO.PLUGIN.AROUND",
    category: "plugins",
    severity: "low",
    confidence: "high",
    title: "around plugin used",
    pattern: /function\s+around[A-Z]\w*\s*\(/,
    path: /\/Plugin\//,
    explanation: "around plugins increase stack depth and cost on every call; Adobe recommends before/after when possible.",
    recommendation: "Use before/after plugins unless you must prevent or wrap the original call.",
    manual: true,
    kinds: PHP
  },

  // --- 7. Exceptions & logging -----------------------------------------------------------------
  {
    id: "PHP.EXCEPTION.EMPTY_CATCH",
    category: "error-handling",
    severity: "medium",
    confidence: "high",
    title: "Empty catch block swallows exceptions",
    multiline: true,
    pattern: /catch\s*\([^)]*\)\s*\{\s*\}/,
    explanation: "Silently ignored exceptions hide failures and leave state inconsistent.",
    recommendation: "Log the exception with context, rethrow, or handle it explicitly.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.EXCEPTION.GENERIC_CATCH",
    category: "error-handling",
    severity: "low",
    confidence: "medium",
    title: "Catching generic \\Exception/\\Throwable",
    pattern: /catch\s*\(\s*\\?(Exception|Throwable)\s+\$/,
    explanation: "Catching everything can hide programming errors and unrelated failures.",
    recommendation: "Catch the specific exceptions you can handle (LocalizedException, NoSuchEntityException, ...).",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.EXCEPTION.MESSAGE_EXPOSED",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Raw exception message/trace exposed to the user",
    pattern: /(add(Error|Exception|Warning)Message|setData|setContents|setBody|__)\s*\([^;]*\$\w+->(getMessage|getTraceAsString)\s*\(|getTraceAsString\s*\(/,
    explanation: "Internal error details (SQL, paths, stack traces) help attackers and confuse customers.",
    recommendation: "Log the exception and show a generic, translated message (except for LocalizedException messages meant for users).",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.LOG.SENSITIVE_DATA",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Possible sensitive data written to logs",
    on: "code",
    pattern:
      /(logger|log|_logger)\w*\s*->\s*(debug|info|notice|warning|error|critical|alert|emergency|log)\s*\([^;]*(pass(word|wd)?|secret|token|api[_-]?key|cvv|cc_?number|card_?number|authorization|getParams\s*\(|getPostValue\s*\(|getContent\s*\()/i,
    explanation: "Passwords, tokens, payment and personal data in logs violate PCI-DSS/GDPR and leak via log access.",
    recommendation: "Remove or mask sensitive fields before logging.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.LOG.ERROR_LOG",
    category: "error-handling",
    severity: "low",
    confidence: "high",
    title: "error_log()/custom file logging instead of Psr\\Log\\LoggerInterface",
    pattern: /\berror_log\s*\(|file_put_contents\s*\([^;]*\.log['"]/,
    on: "code",
    explanation: "Ad-hoc logging bypasses Magento log handlers, rotation and monitoring.",
    recommendation: "Inject Psr\\Log\\LoggerInterface (optionally a virtual type with a custom handler).",
    kinds: PHP_TPL
  },

  // --- 11. Security -------------------------------------------------------------------------------
  {
    id: "PHP.FILE.WRITE",
    category: "security",
    severity: "low",
    confidence: "medium",
    title: "Direct file write detected",
    pattern: /\b(file_put_contents|fwrite|fputs)\s*\(|\bfopen\s*\([^;]*,\s*['"][wax]/,
    on: "code",
    explanation: "Direct file writes require careful path, permission and input validation.",
    recommendation: "Validate and constrain file paths; consider Magento filesystem abstractions where appropriate.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.SUPERGLOBAL",
    category: "security",
    severity: "low",
    confidence: "medium",
    title: "Direct PHP superglobal access detected",
    pattern: /\$_(GET|POST|REQUEST|COOKIE|FILES|SERVER|SESSION|ENV)\b/,
    explanation: "Raw request data may be unvalidated or bypass framework request abstractions.",
    recommendation: "Use the appropriate Magento request interface and validate/sanitize input according to its use.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.UNSAFE.DESERIALIZE",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "PHP unserialize call detected",
    pattern: /(?<![\w>:])unserialize\s*\(/,
    explanation: "Untrusted serialized input can lead to object injection vulnerabilities.",
    recommendation: "Avoid unserializing untrusted data. If unavoidable, strictly constrain allowed classes and validate the source.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.NATIVE_SERIALIZE",
    category: "security",
    severity: "low",
    confidence: "high",
    title: "Native serialize() used instead of Magento SerializerInterface",
    pattern: /(?<![\w>:$])serialize\s*\(/,
    explanation: "Native serialization pairs with unsafe unserialize and is not portable.",
    recommendation: "Use Magento\\Framework\\Serialize\\SerializerInterface (Json).",
    kinds: PHP_TPL
  },
  {
    id: "PHP.EVAL",
    category: "security",
    severity: "critical",
    confidence: "high",
    title: "eval()/assert(string)/preg_replace /e used",
    pattern: /(?<![\w>:$])eval\s*\(|\bassert\s*\(\s*\$/,
    explanation: "Dynamic code execution enables remote code execution if any input reaches it.",
    recommendation: "Remove dynamic evaluation; use explicit logic or configuration.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.SHELL_EXEC",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Shell command execution",
    pattern: /(?<![\w>:$])(exec|shell_exec|system|passthru|proc_open|popen|pcntl_exec)\s*\(|`[^`]*`/,
    explanation: "Shell execution enables command injection and is blocked on many hosting/cloud setups.",
    recommendation: "Avoid shelling out; if unavoidable use escapeshellarg/Symfony Process with a fixed command and allow-listed arguments.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.FILE.INCLUDE_VARIABLE",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "include/require with a variable path (LFI/RFI risk)",
    pattern: /\b(include|require)(_once)?\b\s*\(?\s*\$(?!this->getTemplateFile|block->getTemplateFile)/,
    notPath: /registration\.php$/,
    explanation: "A user-influenced path in include/require leads to local/remote file inclusion.",
    recommendation: "Include only fixed paths; resolve templates through the layout/block system.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.FILE.UPLOAD",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Manual file upload handling",
    pattern: /\bmove_uploaded_file\s*\(|\bis_uploaded_file\s*\(/,
    explanation: "Hand-written upload code often misses extension, MIME, size and path checks.",
    recommendation: "Use Magento\\MediaStorage\\Model\\File\\Uploader with setAllowedExtensions(), setAllowRenameFiles() and a non-executable destination.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.PATH_TRAVERSAL",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "File system path built from request data",
    on: "code",
    pattern: /(file_get_contents|fopen|readfile|unlink|file|copy|rename|mkdir|rmdir|scandir|is_file|file_exists)\s*\([^;]*(getParam|getPost|getQuery|\$_(GET|POST|REQUEST|COOKIE))/,
    explanation: "Request-controlled paths allow reading or deleting arbitrary files (../).",
    recommendation: "Validate against an allow-list, use basename(), and resolve within a fixed directory via Filesystem\\Directory.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.SSRF",
    category: "security",
    severity: "medium",
    confidence: "low",
    title: "Outbound request to a variable URL (possible SSRF)",
    pattern: /\b(file_get_contents|fopen|curl_init|get_headers)\s*\(\s*\$|CURLOPT_URL\s*,\s*\$|->(setUri|setUrl|request)\s*\(\s*(['"]\w+['"]\s*,\s*)?\$(request|url|uri|endpoint|params?)\b/i,
    explanation: "If the URL can be influenced by users, the server can be used to reach internal services.",
    recommendation: "Allow-list hosts/schemes, block private IP ranges and never forward user-supplied URLs.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.OPEN_REDIRECT",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Redirect to a request-controlled URL (open redirect)",
    on: "code",
    pattern: /(setRedirect|setUrl|_redirect|setPath|redirect)\s*\(\s*\$this->(getRequest\(\)|_request|request)->(getParam|getQuery|getPost)|header\s*\(\s*['"]Location:[^;]*\$/i,
    explanation: "Redirect targets taken from the request allow phishing via trusted domains.",
    recommendation: "Validate the URL with Magento\\Framework\\Url\\HostChecker / RedirectInterface::success() or use internal routes only.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.WEAK_RANDOM",
    category: "security",
    severity: "medium",
    confidence: "medium",
    title: "Predictable random generator used for a security value",
    on: "code",
    pattern: /(?<![\w>:$])(rand|mt_rand|uniqid|lcg_value|str_shuffle)\s*\(/,
    exclude: /^(?!.*(token|secret|password|key|nonce|salt|otp|code|hash|coupon)).*$/i,
    explanation: "rand()/mt_rand()/uniqid() are predictable and unsuitable for tokens, passwords or coupon codes.",
    recommendation: "Use random_bytes()/random_int() or Magento\\Framework\\Math\\Random.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.WEAK_CRYPTO",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Weak hashing/encryption for sensitive data",
    on: "code",
    pattern: /(?<![\w>:$])(md5|sha1|crc32|base64_encode|str_rot13)\s*\([^;]*(pass(word|wd)?|secret|token|card|cvv)|openssl_encrypt\s*\([^;]*ECB|\bmcrypt_/i,
    explanation: "MD5/SHA1/base64/ECB do not protect secrets or passwords.",
    recommendation: "Use Magento EncryptorInterface (encrypt/hash with Argon2/SHA256 + key) or password_hash().",
    kinds: PHP_TPL
  },
  {
    id: "PHP.HARDCODED_SECRET",
    category: "security",
    severity: "critical",
    confidence: "medium",
    title: "Hard-coded credential or API key",
    on: "code",
    pattern:
      /((pass(word|wd)?|secret|api[_-]?key|access[_-]?token|auth[_-]?token|private[_-]?key|client[_-]?secret)\w*['"]?\s*(=>|=)\s*['"](?![^'"]*[/{ ])[^'"\s]{8,}['"])|AKIA[0-9A-Z]{16}|sk_live_[0-9a-zA-Z]{16,}|ghp_[0-9A-Za-z]{30,}|-----BEGIN (RSA |EC )?PRIVATE KEY-----/i,
    notPath: TEST_PATH,
    exclude: /XML_PATH|CONFIG_PATH|const\s+\w*(PATH|FIELD|KEY_NAME)|getValue|__\(|_id['"]|Interface::/,
    explanation: "Credentials in source code leak through VCS, backups and builds.",
    recommendation: "Store secrets in encrypted system configuration (backend_model Encrypted) or env.php / environment variables.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.COOKIE.NATIVE",
    category: "security",
    severity: "medium",
    confidence: "high",
    title: "Native setcookie()/session functions used",
    pattern: /(?<![\w>:$])(setcookie|setrawcookie|session_start|session_id|session_regenerate_id|session_destroy)\s*\(/,
    explanation: "Native cookie/session calls bypass Magento's secure, HttpOnly and SameSite handling and session validation.",
    recommendation: "Use CookieManagerInterface with PublicCookieMetadata/SensitiveCookieMetadata and SessionManagerInterface.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.HEADER.NATIVE",
    category: "security",
    severity: "low",
    confidence: "high",
    title: "Native header() call",
    pattern: /(?<![\w>:$])header\s*\(\s*['"$]/,
    explanation: "Headers sent outside the response object can conflict with FPC and security headers.",
    recommendation: "Set headers on the Response/Result object.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.XXE",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "XML parsed with external entities enabled (XXE)",
    pattern: /LIBXML_NOENT|LIBXML_DTDLOAD|libxml_disable_entity_loader\s*\(\s*false|substituteEntities\s*=\s*true/,
    explanation: "Entity expansion lets attackers read local files or trigger SSRF.",
    recommendation: "Parse XML without LIBXML_NOENT/DTDLOAD; use Magento\\Framework\\Xml\\Security for untrusted XML.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.FILE.PERMISSIONS",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "World-writable file permissions",
    pattern: /\b(chmod|mkdir)\s*\([^;]*,\s*0?7[0-7]7\b|\b(chmod|mkdir)\s*\([^;]*,\s*0?666\b/,
    explanation: "World-writable files/directories allow code injection by other system users.",
    recommendation: "Use the minimal permissions (e.g. 0644/0755) and Magento's filesystem abstraction.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.MASS_ASSIGNMENT",
    category: "security",
    severity: "high",
    confidence: "medium",
    title: "Entity populated directly from all request parameters (mass assignment)",
    on: "code",
    pattern: /->(setData|addData|setCustomAttributes|populate)\s*\(\s*\$(this->getRequest\(\)->(getPost(Value)?|getParams)\(\)|request->(getPost(Value)?|getParams)\(\)|post|params|postData|requestData)\s*\)/,
    explanation: "Copying every request field lets attackers set fields such as customer_id, group_id or price.",
    recommendation: "Copy only allow-listed fields, or use a DataObject\\Copy fieldset / data interface hydration.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "PHP.INFO_DISCLOSURE",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "phpinfo()/extract()/parse_str() without target",
    pattern: /(?<![\w>:$])phpinfo\s*\(|(?<![\w>:$])extract\s*\(\s*\$(_|this->getRequest|request|params|post)|(?<![\w>:$])parse_str\s*\(\s*[^,)]+\)/,
    explanation: "phpinfo leaks configuration; extract/parse_str without a target overwrite local variables.",
    recommendation: "Remove phpinfo; access array keys explicitly; always pass a result array to parse_str.",
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.CONTROLLER.CSRF_DISABLED",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "CSRF validation disabled (validateForCsrf returns true)",
    multiline: true,
    pattern: /function\s+validateForCsrf\s*\([^)]*\)\s*:\s*\??bool\s*\{\s*return\s+true\s*;/,
    explanation: "Returning true skips form-key validation, exposing the action to cross-site request forgery.",
    recommendation: "Keep CSRF validation; for external callbacks validate a signature/secret instead and document why.",
    manual: true,
    kinds: PHP
  },

  // --- 28. Performance ----------------------------------------------------------------------------
  {
    id: "MAGENTO.PERF.SLEEP",
    category: "performance",
    severity: "medium",
    confidence: "high",
    title: "sleep()/usleep() in request or cron code",
    pattern: /(?<![\w>:$])u?sleep\s*\(/,
    notPath: TEST_PATH,
    explanation: "Blocking sleeps tie up PHP-FPM workers or cron slots.",
    recommendation: "Use queues/retries with backoff instead of blocking waits.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.PERF.SYNC_HTTP_IN_EVENT",
    category: "performance",
    severity: "medium",
    confidence: "medium",
    title: "Synchronous external HTTP call inside an observer/plugin",
    pattern: /\bcurl_exec\s*\(|->(request|send|post|get)\s*\(\s*['"]https?:|(Curl|ClientInterface|GuzzleHttp\\Client|ZendClient|LaminasClient|HttpClient)\b.*->(request|send|post|get|write)\s*\(/,
    path: /\/(Observer|Plugin)\//,
    explanation: "Remote calls during events/plugins add latency to every intercepted request and fail with the remote system.",
    recommendation: "Publish a message queue message or schedule a cron job; set short timeouts if a sync call is unavoidable.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.CACHE.SESSION_IN_BLOCK",
    category: "cache",
    severity: "medium",
    confidence: "medium",
    title: "Customer/checkout session used in a Block or ViewModel",
    pattern: /\b(Customer\\Model\\Session|Checkout\\Model\\Session|CustomerSession|CheckoutSession)\b|->(customerSession|checkoutSession)->/,
    path: /\/(Block|ViewModel)\//,
    exclude: /^\s*use\s/,
    explanation: "Session data in cacheable blocks is either empty under FPC or leaks private data into public cache.",
    recommendation: "Load private data via customer-data sections / AJAX, or mark the block non-cacheable only on private pages.",
    manual: true,
    once: true,
    kinds: PHP
  },

  // --- 29. Business functionality -------------------------------------------------------------------
  {
    id: "MAGENTO.MSI.LEGACY_STOCK_API",
    category: "msi",
    severity: "medium",
    confidence: "medium",
    title: "Legacy CatalogInventory stock API used with MSI installed",
    pattern: /\b(StockRegistryInterface|StockItemRepositoryInterface|StockStateInterface|StockRegistry|StockState)\b|cataloginventory_stock_(item|status)|->getStockItem\s*\(|->getIsInStock\s*\(/,
    on: "code",
    exclude: /^\s*use\s/,
    when: ctx => ctx.msiInstalled !== false,
    explanation: "Legacy stock APIs ignore sources, reservations and sales channels, giving wrong salability in multi-source setups.",
    recommendation: "Use MSI service contracts: GetProductSalableQtyInterface, IsProductSalableInterface/AreProductsSalableInterface, SourceItemsSaveInterface.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.QUOTE.DIRECT_SAVE",
    category: "business-logic",
    severity: "medium",
    confidence: "medium",
    title: "Quote/order saved through the model instead of the repository",
    pattern: /\$\w*(quote|cart|order)\w*->save\s*\(\s*\)/i,
    explanation: "Direct saves skip repository plugins, totals collection and extension attributes.",
    recommendation: "Use CartRepositoryInterface::save() / OrderRepositoryInterface::save() and collectTotals() once before saving.",
    manual: true,
    kinds: PHP_TPL
  },
  {
    id: "MAGENTO.QUOTE.COLLECT_TOTALS_REPEATED",
    category: "business-logic",
    severity: "medium",
    confidence: "medium",
    title: "collectTotals() called more than once in the same flow",
    multiline: true,
    pattern: /collectTotals\s*\(\s*\)[\s\S]{0,2000}?collectTotals\s*\(\s*\)/,
    once: true,
    explanation: "Each collectTotals() recalculates every total collector (tax, discount, shipping) and can double-apply rules.",
    recommendation: "Call collectTotals() once, right before saving the quote (or use setTotalsCollectedFlag).",
    manual: true,
    kinds: PHP_TPL
  },

  // --- 10. REST / GraphQL ---------------------------------------------------------------------------
  {
    id: "MAGENTO.GQL.EXCEPTION_TYPE",
    category: "api",
    severity: "low",
    confidence: "medium",
    title: "Resolver throws a generic exception instead of a GraphQL exception",
    pattern: /throw\s+new\s+\\?(Exception|LocalizedException|Magento\\Framework\\Exception\\LocalizedException)\s*\(/,
    path: /\/Resolver\//,
    explanation: "Generic exceptions become 'Internal server error' and hide the error category from clients.",
    recommendation: "Throw GraphQlInputException, GraphQlNoSuchEntityException or GraphQlAuthorizationException.",
    kinds: PHP
  }
]);

/** Rules implemented as code (need structure, not just a line). */
const R = ruleMap([
  {
    id: "PHP.CLOSING_TAG",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "Closing ?> tag in a PHP-only file",
    explanation: "Trailing whitespace after ?> can cause 'headers already sent' errors.",
    recommendation: "Remove the closing PHP tag from PHP-only files.",
    kinds: PHP
  },
  {
    id: "PHP.STRICT_TYPES",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "Missing declare(strict_types=1)",
    explanation: "Without strict types, scalar type declarations silently coerce values.",
    recommendation: "Add declare(strict_types=1); after the opening tag in new classes.",
    kinds: PHP
  },
  {
    id: "PHP.MISSING_RETURN_TYPE",
    category: "code-quality",
    severity: "low",
    confidence: "medium",
    title: "Method without a return type declaration",
    explanation: "Missing return types weaken static analysis and API contracts.",
    recommendation: "Declare return types (including void, ?Type, union types where supported).",
    kinds: PHP
  },
  {
    id: "PHP.UNTYPED_PARAMETER",
    category: "code-quality",
    severity: "low",
    confidence: "medium",
    title: "Parameter without a type declaration",
    explanation: "Untyped parameters accept any value and hide bugs.",
    recommendation: "Add scalar/class/nullable type declarations to parameters.",
    kinds: PHP
  },
  {
    id: "PHP.UNUSED_IMPORT",
    category: "code-quality",
    severity: "low",
    confidence: "medium",
    title: "Unused use statement",
    explanation: "Unused imports add noise and can hide refactoring leftovers.",
    recommendation: "Remove the unused import.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.LONG_METHOD",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "Excessively long method",
    explanation: "Long methods are hard to test and review (Magento/PHPMD threshold ~100 lines).",
    recommendation: "Extract cohesive parts into private methods or services.",
    kinds: PHP
  },
  {
    id: "PHP.LARGE_CLASS",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "Excessively large class",
    explanation: "Very large classes usually carry several responsibilities.",
    recommendation: "Split into focused services.",
    kinds: PHP
  },
  {
    id: "PHP.DEEP_NESTING",
    category: "code-quality",
    severity: "low",
    confidence: "high",
    title: "Deeply nested conditions/loops",
    explanation: "Nesting deeper than 4 levels makes logic hard to follow and test.",
    recommendation: "Use guard clauses/early returns and extract methods.",
    kinds: PHP
  },
  {
    id: "MAGENTO.DI.TOO_MANY_DEPENDENCIES",
    category: "di",
    severity: "low",
    confidence: "high",
    title: "Constructor with too many dependencies",
    explanation: "More than ~12 injected dependencies indicates a class doing too much.",
    recommendation: "Split responsibilities or group collaborators behind a service.",
    kinds: PHP
  },
  {
    id: "MAGENTO.DI.CONSTRUCTOR_LOGIC",
    category: "di",
    severity: "low",
    confidence: "medium",
    title: "Logic in constructor (method calls beyond assignment)",
    explanation: "Constructors run whenever the object is created (even via proxies/plugins); logic there costs on every request and complicates DI.",
    recommendation: "Keep constructors to property assignments; load data lazily.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.CONFIG_IN_LOOP",
    category: "performance",
    severity: "low",
    confidence: "medium",
    title: "Configuration read inside a loop",
    explanation: "Repeated scopeConfig lookups in hot loops add overhead.",
    recommendation: "Read the value once before the loop.",
    kinds: PHP_TPL
  },
  {
    id: "PHP.EXCEPTION.LOST_PREVIOUS",
    category: "error-handling",
    severity: "low",
    confidence: "medium",
    title: "Exception rethrown without the original as previous",
    explanation: "Dropping the original exception loses the root cause and stack trace.",
    recommendation: "Pass the caught exception as the `previous` argument (e.g. new LocalizedException(__('...'), $e)).",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.CONTROLLER.HTTP_METHOD",
    category: "api",
    severity: "medium",
    confidence: "medium",
    title: "Controller does not declare its HTTP method interface",
    explanation: "Without HttpGet/HttpPostActionInterface the action answers any verb and 2.4 routing/CSRF handling is weaker.",
    recommendation: "Implement HttpGetActionInterface and/or HttpPostActionInterface explicitly.",
    kinds: PHP
  },
  {
    id: "MAGENTO.CONTROLLER.ADMIN_ACL",
    category: "security",
    severity: "high",
    confidence: "high",
    title: "Admin controller without ADMIN_RESOURCE or _isAllowed()",
    explanation: "It falls back to Magento_Backend::admin, so any admin role can execute the action.",
    recommendation: "Declare `public const ADMIN_RESOURCE = 'Vendor_Module::resource'` defined in etc/acl.xml.",
    kinds: PHP
  },
  {
    id: "MAGENTO.SECURITY.IDOR",
    category: "security",
    severity: "medium",
    confidence: "low",
    title: "Entity loaded by request ID without an ownership check",
    explanation: "Customers could access another customer's order/address/quote by changing the ID (IDOR).",
    recommendation: "Verify the entity belongs to the current customer/store (customer_id, store_id) before returning or modifying it.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.PLUGIN.AROUND_NO_PROCEED",
    category: "plugins",
    severity: "high",
    confidence: "high",
    title: "around plugin never calls $proceed",
    explanation: "The original method and all lower-priority plugins are silently skipped.",
    recommendation: "Call $proceed(...$args) or use a before/after plugin; document deliberate short-circuits.",
    kinds: PHP
  },
  {
    id: "MAGENTO.OBSERVER.INTERFACE",
    category: "events",
    severity: "high",
    confidence: "medium",
    title: "Observer class does not implement ObserverInterface",
    explanation: "Magento calls execute(Observer) only on ObserverInterface implementations; others throw at runtime.",
    recommendation: "Implement Magento\\Framework\\Event\\ObserverInterface.",
    kinds: PHP
  },
  {
    id: "MAGENTO.OBSERVER.HEAVY_LOGIC",
    category: "events",
    severity: "low",
    confidence: "medium",
    title: "Observer performs data loading/saving",
    explanation: "Adobe recommends keeping observers small and delegating business logic; DB work in frequent events slows every request.",
    recommendation: "Delegate to a service class; move heavy work to a queue consumer.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.GQL.MISSING_AUTH",
    category: "security",
    severity: "medium",
    confidence: "low",
    title: "GraphQL resolver touching customer/order/cart data without an authorization check",
    explanation: "Resolvers must check the context user type/ID to prevent data exposure.",
    recommendation: "Check $context->getExtensionAttributes()->getIsCustomer() / getUserId() and throw GraphQlAuthorizationException.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.GQL.N_PLUS_ONE",
    category: "performance",
    severity: "low",
    confidence: "low",
    title: "Resolver loads entities one by one",
    explanation: "Field resolvers run per item; per-item repository calls create N+1 queries.",
    recommendation: "Implement BatchResolverInterface or a data provider that loads in bulk / uses ValueFactory deferred loading.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.API.MISSING_DOCBLOCK",
    category: "api",
    severity: "medium",
    confidence: "medium",
    title: "Service contract method without @param/@return annotations",
    explanation: "The Web API serializer and code generators rely on docblock types; missing ones break REST/SOAP exposure.",
    recommendation: "Add full PHPDoc @param and @return types with fully qualified class names.",
    kinds: PHP
  },
  {
    id: "MAGENTO.PERF.HTTP_NO_TIMEOUT",
    category: "integration",
    severity: "medium",
    confidence: "low",
    title: "HTTP client used without an explicit timeout",
    explanation: "A slow third party can hang PHP workers and checkout.",
    recommendation: "Set connect/read timeouts and handle retries/failures explicitly.",
    manual: true,
    kinds: PHP
  },
  {
    id: "MAGENTO.CRON.NO_LOCK",
    category: "cron",
    severity: "low",
    confidence: "low",
    title: "Cron job without a lock against concurrent runs",
    explanation: "Long cron jobs can overlap and process the same data twice.",
    recommendation: "Use LockManagerInterface (or a flag) to prevent overlapping executions and process in batches.",
    manual: true,
    kinds: PHP
  }
]);


function parseUses(bare: string): Array<{ fqcn: string; alias: string; offset: number }> {
  const out: Array<{ fqcn: string; alias: string; offset: number }> = [];
  const classAt = bare.search(/\b(class|interface|trait|enum)\s+\w+/);
  const head = classAt >= 0 ? bare.slice(0, classAt) : bare;
  const re = /^[ \t]*use\s+(?!function\b|const\b)([\w\\]+)(?:\s+as\s+(\w+))?\s*;/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(head))) {
    const alias = m[2] ?? m[1].split("\\").pop()!;
    out.push({ fqcn: m[1].replace(/^\\/, ""), alias, offset: m.index });
  }
  return out;
}

function structuralChecks(t: Texts, ctx: FileContext): ReviewFinding[] {
  const out: ReviewFinding[] = [];
  const { bare, raw, starts, lines } = t;
  const isPhpFile = ctx.kind === "php";
  const isClassFile = /\b(class|interface|trait|enum)\s+\w+/.test(bare);
  const path = ctx.path;
  const isTest = TEST_PATH.test(path);
  const at = (line: number) => lines[line - 1] ?? "";

  if (isPhpFile) {
    const lastClose = raw.lastIndexOf("?>");
    if (lastClose >= 0 && raw.slice(lastClose + 2).trim() === "" && !/<html|<div|<\/\w+>/i.test(raw) && bare.slice(lastClose, lastClose + 2) === "?>") {
      const line = lineOf(starts, lastClose);
      out.push(makeFinding(R["PHP.CLOSING_TAG"], line, at(line)));
    }
    if (isClassFile && !/declare\s*\(\s*strict_types\s*=\s*1\s*\)/.test(bare) && !isTest) {
      out.push(makeFinding(R["PHP.STRICT_TYPES"], 1, at(1)));
    }
  }

  // Unused imports (PHP and templates).
  for (const u of parseUses(bare)) {
    const end = raw.indexOf(";", u.offset);
    const withoutUse = raw.slice(0, u.offset) + raw.slice(end + 1);
    if (!new RegExp(`\\b${u.alias}\\b`).test(withoutUse)) {
      const line = lineOf(starts, u.offset + Math.max(0, bare.slice(u.offset).search(/\S/)));
      out.push(makeFinding(R["PHP.UNUSED_IMPORT"], line, at(line), { title: `Unused use statement (${u.alias})` }));
    }
  }

  const fns = functionBlocks(bare, starts);
  const loops = loopRanges(bare, ctx.kind === "phtml" ? "phtml" : "php");

  if (isPhpFile) {
    if (isClassFile && lines.length > 1000) {
      out.push(makeFinding(R["PHP.LARGE_CLASS"], 1, `${lines.length} lines`, { title: `Excessively large class (${lines.length} lines)` }));
    }
    for (const fn of fns) {
      const len = fn.endLine - fn.startLine + 1;
      if (len > 100) out.push(makeFinding(R["PHP.LONG_METHOD"], fn.startLine, at(fn.startLine), { title: `Excessively long method ${fn.name}() (${len} lines)` }));
      const depth = maxDepth(bare, fn.open, fn.close);
      if (depth > 4) out.push(makeFinding(R["PHP.DEEP_NESTING"], fn.startLine, at(fn.startLine), { title: `Deeply nested logic in ${fn.name}() (depth ${depth})` }));
      if (isClassFile && !isTest && !/^__/.test(fn.name)) {
        const header = bare.slice(fn.start, fn.open);
        const closeParen = header.lastIndexOf(")");
        if (closeParen >= 0 && !/:\s*[?\\\w|&]+/.test(header.slice(closeParen))) {
          out.push(makeFinding(R["PHP.MISSING_RETURN_TYPE"], fn.startLine, at(fn.startLine)));
        }
      }
      if (isClassFile && !isTest && fn.params.trim()) {
        const untyped = fn.params
          .split(",")
          .map(p => p.trim().replace(/^((public|protected|private|readonly)\s+)+/, ""))
          .filter(p => /^(\.\.\.)?&?\$\w+/.test(p));
        if (untyped.length > 0) out.push(makeFinding(R["PHP.UNTYPED_PARAMETER"], fn.startLine, at(fn.startLine)));
      }
      if (fn.name === "__construct") {
        const paramCount = fn.params.split(",").filter(p => p.includes("$")).length;
        if (paramCount > 12) {
          out.push(makeFinding(R["MAGENTO.DI.TOO_MANY_DEPENDENCIES"], fn.startLine, at(fn.startLine), { title: `Constructor with ${paramCount} dependencies` }));
        }
        const body = bare.slice(fn.open + 1, fn.close);
        const stmt = body
          .split(";")
          .find(s => /->\w+\s*\(|::\w+\s*\(/.test(s) && !/parent::__construct|::class|ObjectManager::getInstance|\?\?/.test(s));
        if (stmt) {
          const off = fn.open + 1 + body.indexOf(stmt) + Math.max(0, stmt.search(/\S/));
          const line = lineOf(starts, off);
          out.push(makeFinding(R["MAGENTO.DI.CONSTRUCTOR_LOGIC"], line, at(line)));
        }
      }
      if (/^around[A-Z]/.test(fn.name) && /\/Plugin\//.test(path)) {
        const body = bare.slice(fn.open, fn.close);
        const pm = /(?:callable|\\?Closure)\s+\$(\w+)/.exec(fn.params);
        const varName = pm ? pm[1] : "proceed";
        if (!new RegExp(`\\$${varName}\\s*\\(|call_user_func(_array)?\\s*\\(\\s*\\$${varName}`).test(body)) {
          out.push(makeFinding(R["MAGENTO.PLUGIN.AROUND_NO_PROCEED"], fn.startLine, at(fn.startLine), { title: `around plugin ${fn.name}() never calls $${varName}` }));
        }
      }
    }
  }

  // N+1 / writes / config inside loops.
  const seen = new Set<string>();
  const scan = (re: RegExp, rule: RuleMeta) => {
    const g = new RegExp(re.source, "g");
    let m: RegExpExecArray | null;
    while ((m = g.exec(bare))) {
      if (!inRanges(m.index, loops)) continue;
      const line = lineOf(starts, m.index);
      const key = `${rule.id}:${line}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(makeFinding(rule, line, at(line)));
    }
  };
  // Topic analyzers (src/topics/<topic>/php-rules.ts): database queries, ...
  {
    const scanCtx: PhpScan = { t, ctx, bare, raw, starts, lines, fns, loops, isPhpFile, isClassFile, isTest, classDecl: /\b((?:abstract\s+|final\s+|readonly\s+)*)class\s+(\w+)([^{]*)\{/.exec(bare), path, at, seen };
    for (const hook of PHP_TOPIC_HOOKS) out.push(...hook(scanCtx));
  }
  if (!isTest) {
    scan(/->(getValue|isSetFlag)\s*\(\s*(self::|static::|['"])/, R["MAGENTO.PERF.CONFIG_IN_LOOP"]);
  }

  if (!isPhpFile) return out;

  {
    const re = /catch\s*\([^$)]*\$(\w+)\s*\)\s*\{/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(bare))) {
      const open = m.index + m[0].length - 1;
      const close = matchBracket(bare, open);
      if (close < 0) continue;
      const body = bare.slice(open, close);
      const thr = /throw\s+new\s+[\\\w]+\s*\(([^;]*)\)\s*;/g;
      let tm: RegExpExecArray | null;
      while ((tm = thr.exec(body))) {
        if (!new RegExp(`\\$${m[1]}\\b`).test(tm[1])) {
          const line = lineOf(starts, open + tm.index);
          out.push(makeFinding(R["PHP.EXCEPTION.LOST_PREVIOUS"], line, at(line)));
        }
      }
    }
  }

  const classDecl = /\b((?:abstract\s+|final\s+|readonly\s+)*)class\s+(\w+)([^{]*)\{/.exec(bare);
  const classHeader = classDecl ? classDecl[3] : "";
  const isAbstract = classDecl ? /abstract/.test(classDecl[1] ?? "") : false;
  const classLine = classDecl ? lineOf(starts, classDecl.index) : 1;

  if (classDecl && !isAbstract && /\/Controller\//.test(path) && !isTest) {
    const declared = /Http(Get|Post|Put|Delete|Patch|Head|Options)ActionInterface/.test(bare);
    const isAdmin = /\/Controller\/Adminhtml\//.test(path);
    if (!declared && /function\s+execute\s*\(/.test(bare)) {
      out.push(makeFinding(R["MAGENTO.CONTROLLER.HTTP_METHOD"], classLine, at(classLine)));
    }
    if (isAdmin && /extends\s+[\\\w]*Action\b/.test(classHeader) && !/ADMIN_RESOURCE\s*=/.test(bare) && !/function\s+_isAllowed\s*\(/.test(bare)) {
      out.push(makeFinding(R["MAGENTO.CONTROLLER.ADMIN_ACL"], classLine, at(classLine)));
    }
    if (
      !isAdmin &&
      /getParam\s*\(\s*['"](\w*_?id)['"]/i.test(t.code) &&
      /->(load|getById|get)\s*\(/.test(bare) &&
      !/getCustomerId|getCustomer\(\)->getId|customerSession|CustomerSession|getCustomerSession|isLoggedIn|canView|OrderViewAuthorization|getUserId/i.test(bare)
    ) {
      out.push(makeFinding(R["MAGENTO.SECURITY.IDOR"], classLine, at(classLine)));
    }
  }

  if (classDecl && !isAbstract && /\/Observer\//.test(path) && !isTest) {
    if (!/ObserverInterface/.test(bare) && /function\s+execute\s*\(/.test(bare)) out.push(makeFinding(R["MAGENTO.OBSERVER.INTERFACE"], classLine, at(classLine)));
    const heavy = bare.search(/->(save|load|getList|getCollection|query|fetchAll)\s*\(|Repository->|CollectionFactory->create/);
    if (heavy >= 0) {
      const line = lineOf(starts, heavy);
      out.push(makeFinding(R["MAGENTO.OBSERVER.HEAVY_LOGIC"], line, at(line)));
    }
  }

  if (/ResolverInterface|BatchResolverInterface/.test(bare) && /function\s+resolve\s*\(/.test(bare) && !isTest) {
    if (
      /(customer|order|cart|quote|address|wishlist|invoice|creditmemo)/i.test(path + bare.slice(0, 3000)) &&
      !/getUserId\s*\(|getIsCustomer\s*\(|GraphQlAuthorizationException|getUserType\s*\(|CheckCustomerAccount|GetCartForUser|getCartForUser|isAllowed/.test(bare)
    ) {
      out.push(makeFinding(R["MAGENTO.GQL.MISSING_AUTH"], classLine, at(classLine)));
    }
    const per = bare.search(/Repository->(get|getById)\s*\(|->load\s*\(/);
    if (per >= 0 && !/BatchResolverInterface|BatchServiceContractResolverInterface|ValueFactory/.test(bare)) {
      const line = lineOf(starts, per);
      out.push(makeFinding(R["MAGENTO.GQL.N_PLUS_ONE"], line, at(line)));
    }
  }

  if (/\/Api\//.test(path) && /\binterface\s+\w+/.test(bare) && !isTest) {
    const re = /public\s+function\s+(\w+)\s*\(([^)]*)\)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(bare))) {
      const before = raw.slice(Math.max(0, m.index - 2000), m.index);
      const lastDoc = before.lastIndexOf("/**");
      const lastEnd = before.lastIndexOf("*/");
      const doc = lastDoc >= 0 && lastEnd > lastDoc ? before.slice(lastDoc, lastEnd) : "";
      const between = lastEnd >= 0 ? before.slice(lastEnd + 2) : before;
      const needsParam = m[2].includes("$");
      if (!doc || /[;}]/.test(between) || !/@return/.test(doc) || (needsParam && !/@param/.test(doc))) {
        const line = lineOf(starts, m.index);
        out.push(makeFinding(R["MAGENTO.API.MISSING_DOCBLOCK"], line, at(line), { title: `Service contract method ${m[1]}() without complete @param/@return annotations` }));
      }
    }
  }

  const httpClient = bare.search(/\bcurl_init\s*\(|GuzzleHttp\\Client|HTTP\\Client\\Curl|CurlFactory|Laminas\\Http\\Client|LaminasClient/);
  if (httpClient >= 0 && !/timeout|TIMEOUT/i.test(raw) && !isTest) {
    const line = lineOf(starts, httpClient);
    out.push(makeFinding(R["MAGENTO.PERF.HTTP_NO_TIMEOUT"], line, at(line)));
  }

  if (/\/Cron\//.test(path) && classDecl && !isTest && !/LockManagerInterface|->lock\s*\(|FlagManager|isLocked/.test(bare) && /->(getCollection|getList|save|create)\s*\(/.test(bare)) {
    out.push(makeFinding(R["MAGENTO.CRON.NO_LOCK"], classLine, at(classLine)));
  }

  return out;
}

/** Analyze PHP or PHTML source. The optional context enables path-aware rules. */
export function analyzePhp(source: string, ctx: Partial<FileContext> = {}): ReviewFinding[] {
  const fullCtx: FileContext = { ...ctx, path: ctx.path ?? "", kind: ctx.kind ?? "php" };
  const t = texts(source, mask(source, fullCtx.kind === "phtml" ? "phtml" : "php"));
  return [...runPatternRules(patternRules, t, fullCtx), ...runPatternRules(PHP_TOPIC_PATTERN_RULES, t, fullCtx), ...structuralChecks(t, fullCtx)].sort((a, b) => a.line - b.line);
}
