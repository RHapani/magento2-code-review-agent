/**
 * The complete Magento 2 / Adobe Commerce code review checklist (30 categories).
 *
 * Format:
 *   # <group letter> | <group title>
 *   ## <number> | <file kinds, comma separated> | <title>
 *   ### <optional sub-heading>
 *   - <check> {auto:RULE.ID,...} {tool:phpcs,...}
 *
 * {auto:...} = covered by built-in deterministic rules (see list_review_rules).
 * {tool:...} = covered by an optional external analyzer (run_static_analysis).
 * Items without markers are AI-guided: the reviewer must verify them by reading code.
 */
export const CHECKLIST_SOURCE = String.raw`
# A | PHP code review

## 1 | php | PHP coding standards and syntax
- PSR-1, PSR-2 and applicable PSR-12 standards. {tool:phpcs}
- Adobe Commerce / Magento PHP coding standards. {auto:PHP.GOTO} {tool:phpcs}
- PHP version compatibility with the project's configured version. {auto:PHP.DEPRECATED_FUNCTION,COMPOSER.PHP_CONSTRAINT} {tool:phpcs,phpstan,php-lint}
- Correct namespaces and class naming conventions. {tool:phpcs}
- Correct class, method and property visibility. {tool:phpcs}
- Correct use of final, abstract and static. {tool:phpstan}
- Strict type declarations where appropriate. {auto:PHP.STRICT_TYPES}
- Correct parameter and return types. {auto:PHP.MISSING_RETURN_TYPE,PHP.UNTYPED_PARAMETER} {tool:phpstan}
- Nullable type handling. {tool:phpstan}
- Correct use of void, bool, int, string, array and object types. {tool:phpstan}
- Avoid unnecessary type casting. {tool:phpstan}
- Avoid unused variables, imports and methods. {auto:PHP.UNUSED_IMPORT} {tool:phpmd,phpstan}
- Avoid duplicate code. {tool:phpmd}
- Avoid deeply nested conditions. {auto:PHP.DEEP_NESTING} {tool:phpmd}
- Avoid excessively long methods. {auto:PHP.LONG_METHOD} {tool:phpmd}
- Avoid excessively large classes. {auto:PHP.LARGE_CLASS} {tool:phpmd}
- Correct exception handling. {auto:PHP.EXCEPTION.EMPTY_CATCH,PHP.EXCEPTION.GENERIC_CATCH,PHP.EXCEPTION.LOST_PREVIOUS}
- No PHP warnings, notices or deprecated functionality. {auto:PHP.DEPRECATED_FUNCTION,PHP.ERROR_SUPPRESSION,PHP.SYNTAX_ERROR} {tool:phpstan,php-lint}
- No closing PHP tag in PHP-only files. {auto:PHP.CLOSING_TAG}
- No direct output using echo, print_r, var_dump or die. {auto:PHP.DEBUG.OUTPUT,PHP.ECHO.OUTPUT}
- No debug statements or temporary development code. {auto:PHP.DEBUG.OUTPUT,PHP.DEV.TODO,JS.DEBUG}

## 2 | php,xml | Magento architecture and design patterns
- Follow Magento 2 service contract architecture.
- Use interfaces for service contracts. {auto:MAGENTO.API.MISSING_DOCBLOCK}
- Follow Repository pattern appropriately. {auto:MAGENTO.PHP.DEPRECATED_MODEL_SAVE}
- Follow Factory pattern where required. {auto:MAGENTO.PHP.DIRECT_INSTANTIATION}
- Use Proxy for appropriate lazy-loading scenarios.
- Use SearchCriteria for repository searches.
- Avoid ObjectManager direct usage. {auto:MAGENTO.PHP.OBJECT_MANAGER}
- Avoid direct dependency retrieval from global objects. {auto:PHP.GLOBAL_STATE,MAGENTO.PHP.REGISTRY}
- Avoid unnecessary inheritance from core classes. {auto:MAGENTO.CONTROLLER.LEGACY_ACTION}
- Avoid overriding core functionality unnecessarily. {auto:DI.PREFERENCE_CORE,THEME.CORE_TEMPLATE_OVERRIDE}
- Prefer plugins when appropriate. {auto:DI.PREFERENCE_CORE}
- Use observers for event-driven functionality.
- Use preference only when genuinely required. {auto:DI.PREFERENCE_CORE}
- Avoid preference conflicts between modules. {auto:DI.PREFERENCE_CONFLICT}
- Follow Magento module boundaries. {auto:MODULE.UNDECLARED_DEPENDENCY}
- Avoid circular dependencies.
- Avoid business logic inside controllers. {auto:MAGENTO.CONTROLLER.BUSINESS_LOGIC}
- Avoid business logic inside Blocks. {auto:MAGENTO.BLOCK.BUSINESS_LOGIC}
- Avoid business logic inside templates. {auto:TPL.BUSINESS_LOGIC}
- Keep business logic in appropriate service/model classes.
- Avoid unnecessary direct core class modifications.
- Check compatibility with existing Magento functionality.

## 3 | php,xml | Dependency Injection (DI)
- Correct constructor dependency injection. {auto:MAGENTO.DI.CONSTRUCTOR_LOGIC}
- Avoid ObjectManager in production code. {auto:MAGENTO.PHP.OBJECT_MANAGER}
- Avoid unnecessary constructor dependencies. {auto:MAGENTO.DI.TOO_MANY_DEPENDENCIES} {tool:phpmd}
- Avoid injecting concrete classes when an appropriate interface exists.
- Verify constructor argument types. {tool:phpstan}
- Verify DI configuration XML. {auto:XML.MALFORMED,XML.SCHEMA_LOCATION,DI.ARGUMENT_TYPE} {tool:xmllint}
- Validate preference definitions. {auto:DI.PREFERENCE_TYPE_MISMATCH,XREF.CLASS_NOT_FOUND}
- Validate virtual types. {auto:DI.VIRTUALTYPE_INVALID,XREF.CLASS_NOT_FOUND}
- Validate argument definitions. {auto:DI.ARGUMENT_TYPE}
- Validate plugin definitions. {auto:DI.PLUGIN_INVALID,PLUGIN.METHOD_TARGET_MISSING}
- Check plugin sort order. {auto:DI.PLUGIN_SORT_ORDER,PLUGIN.SORT_ORDER_CONFLICT}
- Check plugin disabled configurations. {auto:DI.PLUGIN_DISABLED}
- Detect conflicting preferences. {auto:DI.PREFERENCE_CONFLICT}
- Detect duplicate plugin registrations. {auto:XML.DUPLICATE_DEFINITION,PLUGIN.NAME_OVERRIDE}
- Identify unnecessary proxies and factories.
- Check circular dependency risks.
- Verify generated code compatibility. {auto:DI.PLUGIN_ON_GENERATED,PLUGIN.TARGET_FINAL}
- Ensure dependencies are available in the relevant application area. {auto:DI.GLOBAL_SCOPE}

## 4 | php,xml | Database and collection operations
- Avoid raw SQL where Magento APIs are appropriate. {auto:MAGENTO.DB.RAW_QUERY}
- Use resource models appropriately. {auto:MAGENTO.PHP.DEPRECATED_MODEL_SAVE}
- Use declarative schema for database changes. {auto:MAGENTO.SETUP.LEGACY_SCRIPTS}
- Validate SQL query construction. {auto:MAGENTO.DB.SQL_INJECTION,MAGENTO.DB.WHERE_CONCAT,MAGENTO.DB.HARDCODED_TABLE}
- Prevent SQL injection. {auto:MAGENTO.DB.SQL_INJECTION,MAGENTO.DB.WHERE_CONCAT}
- Use parameter binding for raw SQL. {auto:MAGENTO.DB.WHERE_CONCAT}
- Avoid loading entire collections unnecessarily. {auto:MAGENTO.DB.UNBOUNDED_COLLECTION,MAGENTO.DB.COUNT_COLLECTION,MAGENTO.DB.ALL_PRODUCTS}
- Avoid loading collections inside loops. {auto:MAGENTO.DB.LOAD_IN_LOOP,MAGENTO.DB.COUNT_IN_LOOP}
- Avoid unnecessary getSize() calls. {auto:MAGENTO.DB.COUNT_FOR_EXISTENCE,MAGENTO.DB.COUNT_IN_LOOP}
- Avoid repeated collection filtering.
- Select only required fields. {auto:MAGENTO.DB.SELECT_ALL_ATTRIBUTES,MAGENTO.DB.SELECT_STAR,MAGENTO.DB.SELECT_NO_COLUMNS}
- Avoid unnecessary joins. {auto:MAGENTO.DB.JOIN_EAV_VALUE_TABLE,MAGENTO.EAV.MANY_ATTRIBUTE_JOINS}
- Check proper table aliases.
- Check indexes for frequently queried columns. {auto:DB.LOOKUP_COLUMN_NO_INDEX}
- Add composite indexes when query conditions filter on several columns together.
- Use EXPLAIN to analyze expensive custom queries.
- Check slow query logs before deciding which indexes to add.
- Check foreign keys and constraints. {auto:DB.FK_ON_DELETE,DB.FK_TYPE_MISMATCH}
- Check unique constraints.
- Check database transaction handling. {auto:MAGENTO.DB.TRANSACTION_NO_ROLLBACK}
- Check rollback handling. {auto:MAGENTO.DB.TRANSACTION_NO_ROLLBACK}
- Avoid unnecessary database writes. {auto:MAGENTO.DB.SAVE_IN_LOOP}
- Avoid N+1 query problems. {auto:MAGENTO.DB.LOAD_IN_LOOP,MAGENTO.GQL.N_PLUS_ONE}
- Verify pagination implementation. {auto:MAGENTO.DB.UNBOUNDED_COLLECTION,MAGENTO.DB.SEARCH_CRITERIA_NO_PAGE,MAGENTO.DB.FETCH_UNBOUNDED,GQL.SCHEMA.PAGINATION}
- Check large catalog scalability. {auto:MAGENTO.DB.ALL_PRODUCTS,MAGENTO.DB.JOIN_EAV_VALUE_TABLE}
- Check query performance for EAV attributes. {auto:MAGENTO.DB.SELECT_ALL_ATTRIBUTES,MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE,MAGENTO.EAV.DIRECT_VALUE_TABLE_QUERY,MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP}
- Avoid loading the same entity or running the same query more than once per request. {auto:MAGENTO.DB.REPEATED_LOAD}
- Check store, website and customer scope handling.

## 5 | php | Magento Models, Resource Models and Repositories
- Correct model/resource model mapping.
- Correct collection factory usage.
- Correct repository implementation.
- Correct interface implementation. {auto:DI.PREFERENCE_TYPE_MISMATCH}
- Correct entity loading and saving. {auto:MAGENTO.PHP.DEPRECATED_MODEL_SAVE}
- Avoid unnecessary model reloads. {auto:MAGENTO.DB.LOAD_IN_LOOP,MAGENTO.DB.REPEATED_LOAD}
- Avoid duplicate save operations. {auto:MAGENTO.DB.SAVE_IN_LOOP}
- Check before/after save logic.
- Check delete operations.
- Check data validation.
- Check entity lifecycle behavior.
- Check extension attributes. {auto:XREF.CLASS_NOT_FOUND}
- Check custom attributes.
- Check data persistence.
- Check repository search criteria.
- Check pagination and sorting.
- Check exception handling for missing entities.

## 6 | php,xml | Controllers and API implementation
- Correct controller interface implementation. {auto:MAGENTO.CONTROLLER.HTTP_METHOD,MAGENTO.CONTROLLER.LEGACY_ACTION}
- Correct HTTP method usage. {auto:MAGENTO.CONTROLLER.HTTP_METHOD,WEBAPI.INVALID}
- Correct request validation. {auto:MAGENTO.API.ARGS_NOT_VALIDATED}
- Correct response handling. {auto:PHP.ECHO.OUTPUT,PHP.HEADER.NATIVE}
- Correct status codes. {auto:MAGENTO.API.GENERIC_EXCEPTION}
- Correct JSON response structure.
- Correct API interface implementation. {auto:MAGENTO.API.MISSING_DOCBLOCK,XREF.METHOD_NOT_FOUND}
- Proper authentication and authorization. {auto:WEBAPI.ANONYMOUS,MAGENTO.GQL.MISSING_AUTH}
- ACL enforcement. {auto:MAGENTO.CONTROLLER.ADMIN_ACL,ACL.UNDEFINED_RESOURCE}
- Input sanitization. {auto:PHP.SUPERGLOBAL,PHP.MASS_ASSIGNMENT}
- Output escaping. {auto:TPL.XSS.UNESCAPED_OUTPUT,PHP.EXCEPTION.MESSAGE_EXPOSED}
- CSRF protection. {auto:MAGENTO.CONTROLLER.CSRF_DISABLED}
- Form key validation where applicable. {auto:TPL.FORM_KEY,MAGENTO.CONTROLLER.CSRF_DISABLED}
- Avoid exposing sensitive information. {auto:PHP.EXCEPTION.MESSAGE_EXPOSED,PHP.INFO_DISCLOSURE}
- Validate customer ownership of requested entities. {auto:MAGENTO.SECURITY.IDOR,WEBAPI.MINE_WITHOUT_FORCE}
- Validate guest versus authenticated customer access. {auto:WEBAPI.ANONYMOUS}
- Avoid trusting request parameters. {auto:PHP.MASS_ASSIGNMENT,PHP.OPEN_REDIRECT,PHP.PATH_TRAVERSAL}
- Check API idempotency where required. {auto:MAGENTO.API.RETRY_NON_IDEMPOTENT}
- Avoid excessive database operations in API requests. {auto:MAGENTO.DB.LOAD_IN_LOOP}

## 7 | php,js | Exception handling and logging
- Avoid empty catch blocks. {auto:PHP.EXCEPTION.EMPTY_CATCH,JS.EMPTY_CATCH}
- Avoid swallowing exceptions. {auto:PHP.EXCEPTION.EMPTY_CATCH}
- Catch specific exceptions instead of generic exceptions where possible. {auto:PHP.EXCEPTION.GENERIC_CATCH}
- Avoid exposing internal stack traces to customers. {auto:PHP.EXCEPTION.MESSAGE_EXPOSED}
- Use Magento logger interfaces. {auto:PHP.LOG.ERROR_LOG}
- Use appropriate log levels.
- Avoid logging passwords, tokens, payment information or personal data. {auto:PHP.LOG.SENSITIVE_DATA,MAGENTO.API.LOG_PAYLOAD}
- Avoid excessive production logging.
- Include useful context in error logs.
- Preserve original exceptions where appropriate. {auto:PHP.EXCEPTION.LOST_PREVIOUS}
- Ensure exceptions do not leave transactions incomplete. {auto:MAGENTO.DB.TRANSACTION_NO_ROLLBACK}

## 8 | php,xml | Plugins, Observers and Events
### Plugins
- Validate before, after and around methods. {auto:PLUGIN.METHOD_TARGET_MISSING,PLUGIN.NOT_PUBLIC,PLUGIN.NO_METHODS}
- Verify intercepted class and method actually exist. {auto:XREF.CLASS_NOT_FOUND,PLUGIN.METHOD_TARGET_MISSING}
- Check whether the method is interceptable. {auto:PLUGIN.METHOD_NOT_INTERCEPTABLE}
- Detect plugins on non-interceptable classes/methods. {auto:PLUGIN.TARGET_FINAL,PLUGIN.METHOD_NOT_INTERCEPTABLE,DI.PLUGIN_ON_GENERATED}
- Detect unnecessary around plugins. {auto:MAGENTO.PLUGIN.AROUND,MAGENTO.PLUGIN.AROUND_NO_PROCEED}
- Detect plugins modifying the original subject unexpectedly.
- Check plugin execution order. {auto:DI.PLUGIN_SORT_ORDER}
- Check sortOrder conflicts. {auto:PLUGIN.SORT_ORDER_CONFLICT}
- Check plugin scope (global, frontend, adminhtml, webapi_rest, etc.). {auto:DI.GLOBAL_SCOPE}
- Check plugin recursion risks.
- Check multiple plugins modifying the same functionality. {auto:DI.PLUGIN_SORT_ORDER,PLUGIN.NAME_OVERRIDE}
- Check compatibility with other installed extensions. {auto:PLUGIN.NAME_OVERRIDE,DI.PREFERENCE_CONFLICT}
- Check plugin statefulness.
- Check database operations inside frequently executed plugins. {auto:MAGENTO.PLUGIN.DB_CALL}
- Check method signature compatibility. {tool:phpstan}
### Observers
- Validate event name. {auto:EVT.EVENT_NAME}
- Verify event is dispatched in the intended execution flow.
- Check observer area scope. {auto:EVT.GLOBAL_SCOPE}
- Check observer class implementation. {auto:MAGENTO.OBSERVER.INTERFACE,OBSERVER.NOT_OBSERVER_INTERFACE,XREF.CLASS_NOT_FOUND}
- Check unnecessary business logic inside observers. {auto:MAGENTO.OBSERVER.HEAVY_LOGIC}
- Check database queries inside frequently dispatched events. {auto:EVT.FREQUENT_EVENT,MAGENTO.OBSERVER.HEAVY_LOGIC}
- Check observer execution order assumptions.
- Detect duplicate observer registration. {auto:XML.DUPLICATE_DEFINITION,EVT.OBSERVER_NAME_CONFLICT}
- Detect recursive event dispatch.
- Check event object data access.
- Check whether an observer should be replaced with a plugin or service.

## 9 | php,xml | Cron Jobs, Queues and Consumers
- Validate crontab.xml. {auto:CRON.INVALID,XREF.METHOD_NOT_FOUND} {tool:xmllint}
- Check cron group configuration.
- Check cron execution frequency. {auto:CRON.EVERY_MINUTE}
- Check duplicate cron jobs. {auto:XML.DUPLICATE_DEFINITION}
- Check locking mechanisms. {auto:MAGENTO.CRON.NO_LOCK}
- Check concurrent execution. {auto:MAGENTO.CRON.NO_LOCK}
- Check long-running processes. {auto:MAGENTO.PERF.SLEEP}
- Check memory consumption. {auto:MAGENTO.DB.UNBOUNDED_COLLECTION}
- Check database transaction handling. {auto:MAGENTO.DB.TRANSACTION_NO_ROLLBACK}
- Check failure recovery.
- Check retry mechanisms.
- Check idempotency.
- Check deadlock risks.
- Check queue publisher implementation. {auto:QUEUE.TOPIC_UNDECLARED}
- Check queue consumer implementation. {auto:QUEUE.CONSUMER_INVALID,XREF.METHOD_NOT_FOUND}
- Check acknowledgement and rejection handling.
- Check message serialization.
- Check message validation.
- Check duplicate message processing.
- Check consumer concurrency. {auto:QUEUE.MAX_MESSAGES}
- Check queue connection configuration.
- Check failure logging and monitoring.

## 10 | php,graphqls,xml | GraphQL and REST API
- Validate GraphQL schema. {auto:GQL.SCHEMA.MISSING_RESOLVER,GQL.SCHEMA.DOC}
- Validate query and mutation definitions. {auto:GQL.SCHEMA.MISSING_RESOLVER,GQL.SCHEMA.MUTATION_INPUT}
- Validate resolver implementation. {auto:XREF.CLASS_NOT_FOUND,MAGENTO.GQL.EXCEPTION_TYPE}
- Check resolver dependency injection. {auto:MAGENTO.PHP.OBJECT_MANAGER}
- Check authorization. {auto:MAGENTO.GQL.MISSING_AUTH,WEBAPI.ANONYMOUS}
- Check customer authentication. {auto:MAGENTO.GQL.MISSING_AUTH}
- Check guest access. {auto:WEBAPI.ANONYMOUS}
- Check ownership validation. {auto:WEBAPI.MINE_WITHOUT_FORCE,MAGENTO.SECURITY.IDOR}
- Check input validation. {auto:MAGENTO.API.ARGS_NOT_VALIDATED}
- Check output data exposure. {auto:GQL.SCHEMA.SENSITIVE_FIELD,MAGENTO.API.FULL_DATA_RESPONSE}
- Check nullability definitions.
- Check GraphQL type consistency.
- Check N+1 queries. {auto:MAGENTO.GQL.N_PLUS_ONE}
- Check batching and data loading. {auto:MAGENTO.GQL.N_PLUS_ONE}
- Check pagination. {auto:GQL.SCHEMA.PAGINATION}
- Check filtering and sorting.
- Check resolver performance. {auto:MAGENTO.GQL.N_PLUS_ONE,MAGENTO.API.HTTP_IN_RESOLVER}
- Check mutation side effects. {auto:GQL.SCHEMA.MUTATION_CACHE}
- Check caching behavior. {auto:GQL.SCHEMA.CACHE}
- Check GraphQL cache identities and tags. {auto:GQL.SCHEMA.CACHE}
- Check REST webapi.xml. {auto:WEBAPI.INVALID,WEBAPI.ROUTE_CONFLICT,WEBAPI.ANONYMOUS}
- Check service interface exposure. {auto:XREF.METHOD_NOT_FOUND,MAGENTO.API.MISSING_DOCBLOCK}
- Check extension_attributes.xml. {auto:XREF.CLASS_NOT_FOUND}
- Check API data interfaces. {auto:MAGENTO.API.MISSING_DOCBLOCK}
- Check API backward compatibility.
- Check HTTP status codes. {auto:MAGENTO.API.GENERIC_EXCEPTION}
- Check rate limiting and abuse protection. {auto:GQL.QUERY_LIMITS_RAISED}

## 11 | php,phtml,js,xml | Security and vulnerability audit
### Input security
- SQL injection. {auto:MAGENTO.DB.SQL_INJECTION,MAGENTO.DB.WHERE_CONCAT}
- Command injection. {auto:PHP.SHELL_EXEC,PHP.EVAL}
- LDAP injection where applicable.
- Unsafe dynamic query construction. {auto:MAGENTO.SQL.REQUEST_IDENTIFIER,MAGENTO.SQL.EXPR_VARIABLE,MAGENTO.SQL.IN_IMPLODE,MAGENTO.DB.SQL_INJECTION}
- Unvalidated request parameters. {auto:PHP.SUPERGLOBAL,PHP.MASS_ASSIGNMENT}
- Unsafe file uploads. {auto:MAGENTO.SEC.UPLOAD_NO_ALLOWLIST,MAGENTO.SEC.UPLOAD_DANGEROUS_EXT,PHP.FILE.UPLOAD}
- Path traversal. {auto:MAGENTO.SEC.ARCHIVE_EXTRACT,PHP.PATH_TRAVERSAL,PHP.FILE.WRITE}
- Local file inclusion. {auto:PHP.FILE.INCLUDE_VARIABLE}
- Remote file inclusion. {auto:PHP.FILE.INCLUDE_VARIABLE}
- SSRF. {auto:PHP.SSRF}
- Unsafe URL redirects. {auto:PHP.OPEN_REDIRECT,JS.OPEN_REDIRECT}
- Insecure deserialization. {auto:PHP.UNSAFE.DESERIALIZE,PHP.NATIVE_SERIALIZE,PHP.XXE}
### Output security
- Reflected XSS. {auto:TPL.XSS.UNESCAPED_OUTPUT} {tool:phpcs}
- Stored XSS. {auto:MAGENTO.SEC.GRID_RENDERER_RAW,UI.GRID_HTML_CELL,EMAIL.RAW_VAR,TPL.XSS.UNESCAPED_OUTPUT}
- DOM-based XSS. {auto:JS.DOM_XSS,TPL.DOM_XSS,JS.JQUERY_HTML}
- Missing HTML escaping. {auto:TPL.XSS.UNESCAPED_OUTPUT}
- Missing JavaScript escaping. {auto:TPL.XSS.JSON_ENCODE,TPL.XSS.WRONG_CONTEXT}
- Missing URL escaping. {auto:TPL.XSS.WRONG_CONTEXT}
- Unsafe HTML rendering. {auto:TPL.ALPINE.X_HTML,TPL.KO.HTML_BINDING}
- Unsafe inline JavaScript. {auto:TPL.CSP.INLINE_SCRIPT,TPL.CSP.INLINE_HANDLER}
- Unsafe use of innerHTML. {auto:JS.DOM_XSS,TPL.DOM_XSS}
- Unsafe template rendering. {auto:MAGENTO.SEC.TEMPLATE_FILTER_INPUT,TPL.XSS.NOESCAPE_DYNAMIC,TPL.XSS.UNESCAPED_OUTPUT}
### Authentication and authorization
- Missing ACL validation. {auto:MAGENTO.CONTROLLER.ADMIN_ACL,SYSTEM.SECTION_ACL,MENU.NO_RESOURCE,UI.ACL_MISSING}
- Missing customer authorization. {auto:MAGENTO.SECURITY.CUSTOMER_ID_FROM_INPUT,MAGENTO.SECURITY.LOGIN_CHECK,MAGENTO.GQL.MISSING_AUTH,MAGENTO.SECURITY.IDOR}
- Insecure admin controllers. {auto:MAGENTO.CONTROLLER.ADMIN_RESOURCE_GENERIC,MAGENTO.CONTROLLER.ADMIN_ACL}
- Unauthorized API access. {auto:WEBAPI.ANONYMOUS}
- Privilege escalation. {auto:PHP.MASS_ASSIGNMENT}
- Broken access control. {auto:MAGENTO.CONTROLLER.ADMIN_ACL,ACL.UNDEFINED_RESOURCE}
- IDOR vulnerabilities. {auto:MAGENTO.SECURITY.IDOR,WEBAPI.MINE_WITHOUT_FORCE}
- Improper guest access. {auto:WEBAPI.ANONYMOUS}
- Missing ownership checks. {auto:MAGENTO.SECURITY.IDOR}
### Application security
- CSRF vulnerabilities. {auto:MAGENTO.CONTROLLER.GET_STATE_CHANGE,MAGENTO.CONTROLLER.FORM_KEY_OVERRIDE,MAGENTO.SEC.WEBHOOK_NO_SIGNATURE,MAGENTO.CONTROLLER.CSRF_DISABLED}
- Missing form key validation where required. {auto:TPL.FORM_KEY}
- Insecure cookies. {auto:MAGENTO.SEC.COOKIE_INSECURE,PHP.COOKIE.NATIVE}
- Session fixation. {auto:PHP.COOKIE.NATIVE}
- Sensitive information exposure. {auto:PHP.INFO_DISCLOSURE,PHP.EXCEPTION.MESSAGE_EXPOSED,SECURITY.SECRET_FILE_TRACKED}
- Hardcoded credentials. {auto:PHP.HARDCODED_SECRET,JS.HARDCODED_SECRET,INFRA.SECRET_IN_FILE,CONFIG.DEFAULT_SECRET}
- API key exposure. {auto:MAGENTO.SEC.SECRET_IN_FRONTEND,TPL.SECRET_IN_HTML_COMMENT,PHP.HARDCODED_SECRET,JS.HARDCODED_SECRET}
- Password exposure in logs. {auto:PHP.LOG.SENSITIVE_DATA}
- Payment data exposure. {auto:MAGENTO.SEC.CARD_DATA_STORED,PHP.LOG.SENSITIVE_DATA,JS.SENSITIVE_STORAGE}
- Weak random number generation. {auto:PHP.WEAK_RANDOM}
- Weak cryptographic implementation. {auto:MAGENTO.SEC.CUSTOM_CRYPTO,MAGENTO.SEC.TLS_VERIFY_DISABLED,MAGENTO.SEC.TIMING_UNSAFE_COMPARE,PHP.WEAK_CRYPTO}
- Insecure file permissions. {auto:PHP.FILE.PERMISSIONS,INFRA.WORLD_WRITABLE}
- Unsafe shell execution. {auto:PHP.SHELL_EXEC}
- Missing security headers. {auto:MAGENTO.SEC.FRAME_OPTIONS,MAGENTO.SEC.CORS_WILDCARD,NGINX.SECURITY_HEADERS}
- CSP violations. {auto:CSP.UNSAFE_POLICY,TPL.CSP.INLINE_SCRIPT,TPL.CSP.INLINE_HANDLER,CSP.WILDCARD,JS.EVAL}
- Outdated vulnerable dependencies. {tool:composer-audit}
- Unsafe third-party library usage. {auto:TPL.EXTERNAL_SCRIPT,JS.DYNAMIC_SCRIPT} {tool:composer-audit}
### Magento-specific security
- Check etc/acl.xml. {auto:ACL.ID_FORMAT,ACL.MISSING_TITLE,ACL.UNDEFINED_RESOURCE}
- Check etc/webapi.xml. {auto:WEBAPI.GENERIC_RESOURCE,WEBAPI.ANONYMOUS,WEBAPI.MINE_WITHOUT_FORCE,WEBAPI.INVALID}
- Check admin route authorization. {auto:MAGENTO.CONTROLLER.ADMIN_ACL}
- Check backend form protection. {auto:TPL.FORM_KEY,UI.ACL_MISSING}
- Check customer session validation. {auto:MAGENTO.SECURITY.IDOR}
- Check secure configuration handling. {auto:CONFIG.SECURITY_WEAKENED,MAGENTO.SEC.SECURITY_CONFIG_CHANGED,SYSTEM.OBSCURE_NOT_ENCRYPTED,CONFIG.DEFAULT_SECRET}
- Check encryption/decryption usage. {auto:PHP.WEAK_CRYPTO}
- Check Magento serializer usage. {auto:PHP.NATIVE_SERIALIZE,PHP.UNSAFE.DESERIALIZE}
- Check file upload validation. {auto:PHP.FILE.UPLOAD}
- Check mass assignment vulnerabilities. {auto:PHP.MASS_ASSIGNMENT}

# B | XML code review

## 12 | xml | XML syntax and structural validation
- Well-formed XML. {auto:XML.MALFORMED}
- Correct XML declaration. {auto:XML.DECLARATION}
- Correct namespaces. {auto:XML.SCHEMA_LOCATION}
- Correct schema locations. {auto:XML.SCHEMA_LOCATION}
- Correct root elements. {auto:XML.ROOT}
- Correct opening and closing tags. {auto:XML.MALFORMED}
- Correct attribute names. {tool:xmllint}
- Correct attribute values. {tool:xmllint}
- Correct element nesting. {tool:xmllint}
- Duplicate XML attributes. {auto:XML.MALFORMED}
- Duplicate definitions. {auto:XML.DUPLICATE_DEFINITION}
- Invalid XML entities. {auto:XML.MALFORMED}
- Invalid special characters. {auto:XML.MALFORMED}
- Incorrect references. {auto:XREF.CLASS_NOT_FOUND,XREF.METHOD_NOT_FOUND,LAYOUT.TEMPLATE_NOT_FOUND}
- Schema compatibility with Magento version. {tool:xmllint}
- XML validation against relevant XSD files. {auto:XML.XSD_INVALID} {tool:xmllint}

## 13 | xml | di.xml
- Correct preference definitions. {auto:DI.PREFERENCE_TYPE_MISMATCH,XREF.CLASS_NOT_FOUND}
- Preference interface and implementation compatibility. {auto:DI.PREFERENCE_TYPE_MISMATCH}
- Duplicate preferences. {auto:XML.DUPLICATE_DEFINITION}
- Preference conflicts. {auto:DI.PREFERENCE_CONFLICT}
- Correct virtual types. {auto:DI.VIRTUALTYPE_INVALID}
- Correct constructor arguments. {auto:DI.ARGUMENT_TYPE}
- Correct argument types. {auto:DI.ARGUMENT_TYPE}
- Correct object and array arguments. {auto:DI.ARGUMENT_TYPE,XREF.CLASS_NOT_FOUND}
- Correct plugin registration. {auto:DI.PLUGIN_INVALID,PLUGIN.NO_METHODS}
- Plugin sortOrder. {auto:DI.PLUGIN_SORT_ORDER,PLUGIN.SORT_ORDER_CONFLICT}
- Plugin disabled configuration. {auto:DI.PLUGIN_DISABLED}
- Invalid class references. {auto:XREF.CLASS_NOT_FOUND,XREF.NOT_INSTANTIABLE}
- Missing dependencies. {auto:MODULE.UNDECLARED_DEPENDENCY}
- Circular dependency risks.
- Incorrect area-specific configuration. {auto:DI.GLOBAL_SCOPE}
- Unnecessary global DI configuration. {auto:DI.GLOBAL_SCOPE}
- Incorrect shared/non-shared object configuration. {auto:DI.NON_SHARED}

## 14 | xml | events.xml
- Correct event names. {auto:EVT.EVENT_NAME}
- Valid observer classes. {auto:XREF.CLASS_NOT_FOUND,OBSERVER.NOT_OBSERVER_INTERFACE}
- Correct observer names. {auto:EVT.OBSERVER_INVALID}
- Duplicate observer definitions. {auto:XML.DUPLICATE_DEFINITION,EVT.OBSERVER_NAME_CONFLICT}
- Correct application area. {auto:EVT.GLOBAL_SCOPE}
- Missing observer dependencies. {auto:MODULE.UNDECLARED_DEPENDENCY}
- Invalid observer configuration. {auto:EVT.OBSERVER_INVALID} {tool:xmllint}
- Unnecessary global observers. {auto:EVT.GLOBAL_SCOPE,EVT.FREQUENT_EVENT}

## 15 | xml | routes.xml, webapi.xml and acl.xml
- Correct route identifiers. {auto:ROUTE.INVALID}
- Correct frontName. {auto:ROUTE.INVALID}
- Correct controller references.
- Correct router configuration. {auto:ROUTE.INVALID}
- Duplicate routes. {auto:XML.DUPLICATE_DEFINITION}
- Route conflicts. {auto:ROUTE.FRONTNAME_CONFLICT}
- Correct REST route definitions. {auto:WEBAPI.INVALID,WEBAPI.ROUTE_CONFLICT}
- Correct HTTP methods. {auto:WEBAPI.INVALID}
- Correct service interface and method references. {auto:XREF.CLASS_NOT_FOUND,XREF.METHOD_NOT_FOUND}
- Correct ACL resource references. {auto:ACL.UNDEFINED_RESOURCE}
- Correct authentication requirements. {auto:WEBAPI.ANONYMOUS,WEBAPI.MINE_WITHOUT_FORCE}
- Correct anonymous access configuration. {auto:WEBAPI.ANONYMOUS}
- Correct resource inheritance.
- Missing ACL resources. {auto:ACL.UNDEFINED_RESOURCE}
- Incorrect admin resource permissions. {auto:MAGENTO.CONTROLLER.ADMIN_ACL,ACL.ID_FORMAT}

## 16 | xml | Layout XML and UI component XML
### Layout XML
- Correct layout handles.
- Correct block classes. {auto:XREF.CLASS_NOT_FOUND}
- Correct template paths. {auto:LAYOUT.TEMPLATE_NOT_FOUND}
- Correct container references.
- Correct block names. {auto:LAYOUT.BLOCK_NO_NAME}
- Correct parent-child relationships.
- Correct arguments. {auto:XREF.CLASS_NOT_FOUND}
- Correct action declarations. {auto:LAYOUT.ACTION_METHOD}
- Duplicate block definitions. {auto:XML.DUPLICATE_DEFINITION}
- Incorrect cache configuration. {auto:LAYOUT.CACHEABLE_FALSE}
- Incorrect cache identities.
- Incorrect layout update references.
- Invalid layout XML schema. {auto:XML.SCHEMA_LOCATION,XML.ROOT} {tool:xmllint}
### UI Component XML
- Correct component definitions. {auto:XML.ROOT}
- Correct data providers. {auto:XREF.CLASS_NOT_FOUND}
- Correct data source configuration.
- Correct field definitions.
- Correct field types.
- Correct validation configuration.
- Correct UI component dependencies.
- Correct imports, exports and links.
- Correct listing and form configuration.
- Correct modifier references. {auto:XREF.CLASS_NOT_FOUND}
- Correct ACL configuration. {auto:UI.ACL_MISSING,ACL.UNDEFINED_RESOURCE}
- Incorrect JavaScript component references. {auto:UI.JS_COMPONENT_NOT_FOUND}
- Invalid UI component XML schema. {tool:xmllint}

## 17 | xml,php | Other Magento XML configuration
- module.xml: module name, sequence, dependencies. {auto:MODULE.NAME_FORMAT,MODULE.REGISTRATION_MISMATCH,MODULE.UNDECLARED_DEPENDENCY}
- config.xml: default configuration, scope, values. {auto:CONFIG.DEFAULT_SECRET,XREF.CLASS_NOT_FOUND}
- system.xml: admin configuration fields, ACL, source models. {auto:SYSTEM.SECTION_ACL,SYSTEM.OBSCURE_NOT_ENCRYPTED,XREF.CLASS_NOT_FOUND}
- crontab.xml: schedule, cron group, job class. {auto:CRON.INVALID,CRON.EVERY_MINUTE,XREF.METHOD_NOT_FOUND}
- queue.xml: queue topic and consumer configuration. {tool:xmllint}
- communication.xml: message interfaces and handlers. {auto:XREF.CLASS_NOT_FOUND,XREF.METHOD_NOT_FOUND}
- queue_consumer.xml: consumer class and queue mapping. {auto:QUEUE.CONSUMER_INVALID,QUEUE.MAX_MESSAGES}
- queue_publisher.xml: publisher configuration. {auto:QUEUE.TOPIC_UNDECLARED}
- queue_topology.xml: exchange, binding, routing. {auto:QUEUE.TOPIC_UNDECLARED} {tool:xmllint}
- db_schema.xml: table structure, indexes, constraints. {auto:DB.NO_PRIMARY_KEY,DB.COLUMN_DEFINITION,DB.FK_ON_DELETE}
- extension_attributes.xml: attribute type, joins, interfaces. {auto:XREF.CLASS_NOT_FOUND}
- fieldset.xml: field mappings and scope. {tool:xmllint}
- indexer.xml: indexer definitions. {auto:XREF.CLASS_NOT_FOUND,INDEXER.MVIEW}
- mview.xml: subscriptions and changelog. {auto:INDEXER.MVIEW}
- catalog_attributes.xml: catalog attribute configuration. {tool:xmllint}
- acl.xml: resource tree and permissions. {auto:ACL.ID_FORMAT,ACL.MISSING_TITLE,XML.DUPLICATE_DEFINITION}
- widget.xml: widget definitions and parameters. {auto:XREF.CLASS_NOT_FOUND}
- email_templates.xml: email template configuration. {tool:xmllint}
- view.xml: image configuration. {auto:VIEW.IMAGE_DIMENSIONS}
- theme.xml: theme parent and configuration. {auto:THEME.PARENT_NOT_FOUND}
- registration.php: module registration consistency. {auto:MODULE.REGISTRATION_MISMATCH,MODULE.MISSING_FILES}
- Validate each XML against its actual Magento XSD, rather than applying generic XML assumptions. {tool:xmllint}

# C | JavaScript code review

## 18 | js | JavaScript coding standards
- Magento JavaScript coding standards. {tool:eslint}
- ESLint compliance. {tool:eslint}
- Correct module definition. {auto:JS.REQUIREJS.SYNC_REQUIRE}
- Correct dependency declaration. {auto:JS.REQUIREJS.DUPLICATE_DEPENDENCY}
- Correct variable declaration. {tool:eslint}
- Avoid unnecessary global variables. {auto:JS.GLOBAL_VARIABLE}
- Avoid duplicate variable declarations. {tool:eslint}
- Avoid unused dependencies. {auto:JS.REQUIREJS.UNUSED_DEPENDENCY}
- Avoid unused functions. {tool:eslint}
- Avoid unreachable code. {tool:eslint}
- Avoid duplicate event handlers.
- Avoid unnecessary nested callbacks.
- Avoid excessive function complexity. {tool:eslint}
- Correct scope management.
- Correct closure usage.
- Correct promise handling. {auto:JS.EMPTY_CATCH}
- Correct asynchronous operations. {auto:JS.SYNC_AJAX}
- Avoid synchronous AJAX. {auto:JS.SYNC_AJAX}
- Avoid deprecated JavaScript APIs. {auto:JS.DEPRECATED_JQUERY}
- Check browser compatibility.
- Avoid unnecessary polyfills.
- Check memory leaks. {auto:JS.LISTENER_LEAK}
- Check event listener cleanup. {auto:JS.LISTENER_LEAK,TPL.ALPINE.GLOBAL_LISTENER}

## 19 | js,requirejs-config | Magento RequireJS implementation
- Correct define() usage. {auto:JS.REQUIREJS.SYNC_REQUIRE}
- Correct dependency declarations. {auto:JS.REQUIREJS.DUPLICATE_DEPENDENCY}
- Correct module paths. {auto:UI.JS_COMPONENT_NOT_FOUND}
- Correct aliases. {auto:RJS.MAP_CONFLICT}
- Correct requirejs-config.js. {auto:RJS.GLOBAL_DEPS,RJS.SHIM_GLOBAL}
- Correct map configuration. {auto:RJS.MAP_CONFLICT,UI.JS_COMPONENT_NOT_FOUND}
- Correct paths configuration. {auto:RJS.MAP_CONFLICT}
- Correct shim configuration. {auto:RJS.SHIM_GLOBAL}
- Correct mixin configuration. {auto:UI.JS_COMPONENT_NOT_FOUND}
- Detect duplicate module mappings. {auto:RJS.MAP_CONFLICT}
- Detect circular dependencies.
- Detect missing JavaScript dependencies. {auto:UI.JS_COMPONENT_NOT_FOUND}
- Detect unnecessary module loading. {auto:RJS.GLOBAL_DEPS,JS.REQUIREJS.UNUSED_DEPENDENCY}
- Detect duplicate RequireJS modules. {auto:JS.REQUIREJS.DUPLICATE_DEPENDENCY}
- Avoid synchronous require(). {auto:JS.REQUIREJS.SYNC_REQUIRE}
- Check mixin compatibility.
- Check module initialization.
- Check dependency conflicts. {auto:RJS.MAP_CONFLICT}

## 20 | js,html | Magento UI Components and KnockoutJS
- Correct UI component registration.
- Correct component inheritance.
- Correct UI component lifecycle.
- Correct provider configuration.
- Correct observables.
- Correct computed observables.
- Avoid unnecessary subscriptions.
- Dispose subscriptions when necessary. {auto:JS.LISTENER_LEAK}
- Check memory leaks. {auto:JS.LISTENER_LEAK}
- Correct Knockout bindings. {auto:TPL.KO.HTML_BINDING}
- Avoid excessive DOM manipulation. {auto:JS.DOM_QUERY_IN_LOOP}
- Check component initialization.
- Check imports, exports and links.
- Check data provider communication.
- Check UI component performance.
- Validate component dependencies. {auto:UI.JS_COMPONENT_NOT_FOUND}

## 21 | js,phtml | JavaScript security
- XSS vulnerabilities. {auto:JS.DOM_XSS,TPL.XSS.UNESCAPED_OUTPUT}
- Unsafe innerHTML. {auto:JS.DOM_XSS,TPL.DOM_XSS}
- Unsafe eval(). {auto:JS.EVAL}
- Unsafe dynamic script loading. {auto:JS.DYNAMIC_SCRIPT,TPL.EXTERNAL_SCRIPT}
- Hardcoded secrets. {auto:JS.HARDCODED_SECRET}
- Sensitive data in localStorage. {auto:JS.SENSITIVE_STORAGE}
- Sensitive data in sessionStorage. {auto:JS.SENSITIVE_STORAGE}
- Insecure AJAX requests. {auto:JS.INSECURE_HTTP}
- CSRF considerations. {auto:TPL.FORM_KEY}
- Missing authorization checks on server-side endpoints. {auto:MAGENTO.CONTROLLER.ADMIN_ACL,WEBAPI.ANONYMOUS}
- Unsafe URL construction. {auto:JS.OPEN_REDIRECT}
- Open redirect risks. {auto:JS.OPEN_REDIRECT,PHP.OPEN_REDIRECT}
- Unsafe DOM insertion. {auto:JS.DOM_XSS,JS.JQUERY_HTML}
- CSP compatibility. {auto:JS.EVAL,TPL.CSP.INLINE_SCRIPT,TPL.CSP.INLINE_HANDLER}
- Untrusted third-party scripts. {auto:JS.DYNAMIC_SCRIPT,TPL.EXTERNAL_SCRIPT}
- Unsafe JSON parsing.

## 22 | js,requirejs-config,xml | JavaScript performance
- Detect unnecessary JavaScript files loaded on a page. {auto:RJS.GLOBAL_DEPS}
- Identify unused JavaScript dependencies. {auto:JS.REQUIREJS.UNUSED_DEPENDENCY}
- Identify duplicate libraries.
- Identify duplicate module loading. {auto:JS.REQUIREJS.DUPLICATE_DEPENDENCY}
- Detect unnecessary RequireJS dependencies. {auto:JS.REQUIREJS.UNUSED_DEPENDENCY}
- Detect oversized JavaScript files. {auto:JS.LARGE_FILE}
- Identify expensive initialization functions.
- Detect unnecessary DOM queries. {auto:JS.DOM_QUERY_IN_LOOP}
- Detect repeated DOM manipulation. {auto:JS.DOM_QUERY_IN_LOOP}
- Detect excessive event listeners. {auto:JS.LISTENER_LEAK}
- Detect excessive AJAX calls. {auto:JS.AJAX_IN_LOOP}
- Detect duplicate API calls. {auto:JS.AJAX_IN_LOOP}
- Detect synchronous operations. {auto:JS.SYNC_AJAX}
- Detect long-running main-thread tasks.
- Detect unnecessary polling. {auto:JS.POLLING}
- Detect memory leaks. {auto:JS.LISTENER_LEAK}
- Detect large loops.
- Detect expensive JSON processing.
- Identify scripts loaded globally when only one page needs them. {auto:RJS.GLOBAL_DEPS,LAYOUT.REMOTE_ASSET}
- Check lazy-loading opportunities.
- Check defer/async compatibility.
- Check third-party script loading. {auto:TPL.EXTERNAL_SCRIPT,JS.DYNAMIC_SCRIPT,LAYOUT.REMOTE_ASSET}
- Check frontend bundle size. {auto:JS.LARGE_FILE}
- Check compatibility with production bundling and minification. {auto:JS.REQUIREJS.SYNC_REQUIRE}
- Identify JavaScript that can be removed without changing functionality.
- Special rule: never recommend removing a JavaScript dependency simply because it appears unused in one file; check RequireJS mappings, mixins, dynamic loading, layout XML, templates, UI components and runtime dependencies first.

## 23 | phtml,js | Hyvä and Alpine.js review
- Correct Alpine.js component initialization. {auto:TPL.ALPINE.INLINE_DATA}
- Correct x-data. {auto:TPL.ALPINE.INLINE_DATA}
- Correct x-init.
- Correct x-bind.
- Correct x-on.
- Correct x-model.
- Correct x-show and x-if.
- Correct Alpine lifecycle handling.
- Avoid unnecessary global Alpine data. {auto:TPL.ALPINE.GLOBAL_LISTENER,JS.GLOBAL_VARIABLE}
- Avoid duplicate Alpine initialization.
- Detect Alpine memory leaks. {auto:TPL.ALPINE.GLOBAL_LISTENER}
- Check event cleanup. {auto:TPL.ALPINE.GLOBAL_LISTENER}
- Check component reactivity.
- Check Magento customer-data integration.
- Check AJAX and fetch error handling. {auto:TPL.ALPINE.FETCH_ERRORS}
- Check private content handling. {auto:MAGENTO.CACHE.SESSION_IN_BLOCK}
- Check Hyvä compatibility. {auto:TPL.HYVA.REQUIREJS,JS.HYVA.REQUIREJS}
- Check Tailwind integration. {auto:CSS.HYVA_LESS}
- Check CSP compatibility. {auto:TPL.CSP.INLINE_SCRIPT,TPL.ALPINE.X_HTML}
- Check compatibility with supported browser versions.
- Check unnecessary RequireJS dependencies in Hyvä-specific implementations. {auto:TPL.HYVA.REQUIREJS,JS.HYVA.REQUIREJS}
- Check compatibility with the project's installed Hyvä version.
- Architecture distinction: do not enforce RequireJS or KnockoutJS requirements on Hyvä Alpine.js components; identify the frontend technology first (detect_frontend_stack).

# D | LESS, CSS and frontend templates

## 24 | less,css | LESS and CSS coding standards
- Correct LESS syntax. {tool:stylelint}
- Correct variable declarations. {auto:CSS.DUPLICATE_VARIABLE}
- Correct variable naming. {tool:stylelint}
- Avoid duplicate variables. {auto:CSS.DUPLICATE_VARIABLE}
- Avoid excessive nesting. {auto:CSS.DEEP_NESTING}
- Avoid unnecessary selectors. {auto:CSS.EMPTY_RULE,CSS.UNIVERSAL_SELECTOR}
- Avoid overly specific selectors. {auto:CSS.ID_SELECTOR,CSS.DEEP_NESTING}
- Avoid duplicate CSS declarations. {auto:CSS.DUPLICATE_SELECTOR} {tool:stylelint}
- Avoid unnecessary !important. {auto:CSS.IMPORTANT}
- Check mixin definitions.
- Check mixin reuse.
- Check theme inheritance. {auto:THEME.PARENT_NOT_FOUND}
- Check variable overrides.
- Check breakpoint definitions.
- Check responsive design.
- Check mobile-specific styles.
- Check unused selectors.
- Check conflicting styles. {auto:CSS.DUPLICATE_SELECTOR}
- Check CSS specificity conflicts. {auto:CSS.ID_SELECTOR,CSS.IMPORTANT}
- Check unnecessary imports. {auto:CSS.REMOTE_IMPORT}
- Check import order.
- Check compilation compatibility. {auto:CSS.HYVA_LESS} {tool:stylelint}
- Check deprecated LESS functionality.
- Check browser compatibility.
- Check layout shifts caused by styling. {auto:CSS.FONT_DISPLAY}
- Check accessibility-related styling.
- Check dark mode if applicable.
- Check RTL compatibility where applicable.

## 25 | phtml,html | PHTML, HTML and templates
- Correct template structure.
- Correct Magento template conventions. {auto:TPL.DEPRECATED_BLOCK_ESCAPE} {tool:phpcs}
- Avoid business logic inside PHTML. {auto:TPL.BUSINESS_LOGIC}
- Avoid ObjectManager usage. {auto:MAGENTO.PHP.OBJECT_MANAGER}
- Avoid direct model instantiation. {auto:MAGENTO.PHP.DIRECT_INSTANTIATION}
- Correct Block/ViewModel usage. {auto:TPL.BUSINESS_LOGIC}
- Correct escaping of HTML output. {auto:TPL.XSS.UNESCAPED_OUTPUT}
- Correct escaping of attributes. {auto:TPL.XSS.WRONG_CONTEXT}
- Correct escaping of JavaScript values. {auto:TPL.XSS.WRONG_CONTEXT,TPL.XSS.UNESCAPED_OUTPUT}
- Correct escaping of URLs. {auto:TPL.XSS.WRONG_CONTEXT}
- Avoid raw HTML output. {auto:TPL.XSS.UNESCAPED_OUTPUT}
- Check XSS vulnerabilities. {auto:TPL.XSS.UNESCAPED_OUTPUT,TPL.DOM_XSS} {tool:phpcs}
- Check unnecessary loops.
- Check database operations in templates. {auto:TPL.BUSINESS_LOGIC,MAGENTO.DB.LOAD_IN_LOOP}
- Check unnecessary Block calls.
- Check duplicate rendering.
- Check accessibility attributes. {auto:TPL.IMG.ALT}
- Check semantic HTML.
- Check form key implementation. {auto:TPL.FORM_KEY}
- Check customer-specific data handling. {auto:MAGENTO.CACHE.SESSION_IN_BLOCK}
- Check cache-safe rendering. {auto:LAYOUT.CACHEABLE_FALSE}
- Check translations using __().
- Check translation escaping. {auto:TPL.XSS.UNESCAPED_OUTPUT}
- Check responsive markup.
- Check image optimization. {auto:TPL.IMG.DIMENSIONS}
- Check lazy loading. {auto:TPL.IMG.LAZY}

## 26 | phtml,xml,less,css | Magento theme and frontend architecture
- Correct theme registration.
- Correct parent theme. {auto:THEME.PARENT_NOT_FOUND}
- Correct module/theme fallback.
- Correct template override paths.
- Detect duplicate template overrides. {auto:THEME.IDENTICAL_OVERRIDE}
- Detect unused theme files.
- Detect unnecessary core template overrides. {auto:THEME.CORE_TEMPLATE_OVERRIDE,THEME.IDENTICAL_OVERRIDE}
- Check layout XML overrides.
- Check static asset references. {auto:TPL.HARDCODED_URL}
- Check image paths. {auto:TPL.HARDCODED_URL}
- Check fonts and icon loading. {auto:CSS.FONT_DISPLAY,CSS.REMOTE_IMPORT}
- Check RequireJS configuration conflicts. {auto:RJS.MAP_CONFLICT}
- Check Hyvä compatibility. {auto:TPL.HYVA.REQUIREJS,CSS.HYVA_LESS}
- Check frontend dependency conflicts. {auto:RJS.MAP_CONFLICT}
- Check theme-specific cache behavior. {auto:LAYOUT.CACHEABLE_FALSE}
- Check responsive behavior.
- Check accessibility. {auto:TPL.IMG.ALT}
- Check SEO metadata rendering.
- Check canonical URLs.
- Check structured data.
- Check localization and RTL.

# E | Database, indexing and Magento business functionality

## 27 | xml,php | Database schema and setup scripts
- Correct db_schema.xml definitions. {auto:DB.COLUMN_DEFINITION,DB.TABLE_COMMENT,XML.SCHEMA_LOCATION} {tool:xmllint}
- Correct column types. {auto:DB.COLUMN_DEFINITION,DB.COLUMN_TYPE_CHOICE}
- Correct column lengths. {auto:DB.COLUMN_DEFINITION}
- Correct nullable configurations.
- Correct default values.
- Correct primary keys. {auto:DB.NO_PRIMARY_KEY,DB.IDENTITY_SIGNED}
- Correct foreign keys. {auto:DB.FK_ON_DELETE,DB.FK_TYPE_MISMATCH}
- Correct unique constraints.
- Correct indexes. {auto:XML.DUPLICATE_DEFINITION,DB.LOOKUP_COLUMN_NO_INDEX}
- Avoid unnecessary indexes. {auto:DB.REDUNDANT_INDEX}
- Composite indexes match multi-column query conditions. {auto:DB.REDUNDANT_INDEX}
- Check index selectivity.
- Check large table operations.
- Check schema migration compatibility. {auto:MAGENTO.SETUP.LEGACY_SCRIPTS}
- Check db_schema_whitelist.json where applicable. {auto:DB.WHITELIST_MISSING,DB.WHITELIST_OUTDATED}
- Avoid destructive schema changes. {auto:DB.DESTRUCTIVE_CHANGE}
- Check data patches.
- Check schema patches.
- Check patch dependencies.
- Check patch idempotency.
- Check setup upgrade compatibility.
- Check rollback strategy.
- Check existing production data compatibility. {auto:DB.DESTRUCTIVE_CHANGE}

## 28 | php,xml,graphqls | Magento indexing, cache and performance
### Indexers
- Correct indexer implementation.
- Correct indexer registration. {auto:XREF.CLASS_NOT_FOUND}
- Check full reindex performance.
- Check partial reindex performance.
- Check invalidation logic.
- Check changelog subscriptions. {auto:INDEXER.MVIEW}
- Check missing entity updates.
- Check duplicate index processing.
- Check concurrency and locking.
- Check indexer memory usage. {auto:MAGENTO.DB.UNBOUNDED_COLLECTION}
### Caching
- Correct cache identities. {auto:GQL.SCHEMA.CACHE}
- Correct cache tags.
- Correct cache lifetime.
- Correct cache key.
- Correct cache invalidation.
- Correct store/customer/website-specific cache separation. {auto:MAGENTO.CACHE.SESSION_IN_BLOCK}
- Detect private information in public cache. {auto:MAGENTO.CACHE.SESSION_IN_BLOCK}
- Detect missing cache variations.
- Check Varnish compatibility. {auto:LAYOUT.CACHEABLE_FALSE}
- Check Fastly compatibility. {auto:LAYOUT.CACHEABLE_FALSE}
- Check Redis usage.
- Check full-page cache compatibility. {auto:LAYOUT.CACHEABLE_FALSE,MAGENTO.CACHE.SESSION_IN_BLOCK}
- Check stale cache risks.
- Check cache stampede risks.
### Performance
- N+1 query detection. {auto:MAGENTO.DB.LOAD_IN_LOOP,MAGENTO.GQL.N_PLUS_ONE}
- Excessive repository calls. {auto:MAGENTO.DB.LOAD_IN_LOOP}
- Repeated product loads. {auto:MAGENTO.DB.LOAD_IN_LOOP,MAGENTO.DB.REPEATED_LOAD,MAGENTO.EAV.FULL_LOAD_FOR_ATTRIBUTE}
- Repeated category loads. {auto:MAGENTO.DB.LOAD_IN_LOOP,MAGENTO.EAV.CATEGORY_IN_LOOP}
- Repeated configuration retrieval. {auto:MAGENTO.PERF.CONFIG_IN_LOOP}
- Excessive EAV loading. {auto:MAGENTO.DB.SELECT_ALL_ATTRIBUTES,MAGENTO.EAV.ATTRIBUTE_LOOKUP_IN_LOOP,MAGENTO.EAV.MEDIA_GALLERY_IN_LOOP,MAGENTO.EAV.CHILDREN_IN_LOOP}
- Excessive collection loading. {auto:MAGENTO.DB.UNBOUNDED_COLLECTION,MAGENTO.DB.COUNT_COLLECTION}
- Unnecessary object creation.
- Large in-memory arrays. {auto:MAGENTO.DB.ALL_PRODUCTS,MAGENTO.DB.FETCH_UNBOUNDED}
- Excessive serialization.
- Unnecessary API calls. {auto:MAGENTO.PERF.SYNC_HTTP_IN_EVENT,MAGENTO.API.HTTP_IN_LOOP,MAGENTO.API.HTTP_IN_RESOLVER}
- Slow loops. {auto:MAGENTO.DB.LOAD_IN_LOOP,MAGENTO.DB.SAVE_IN_LOOP}
- Unnecessary frontend requests. {auto:JS.AJAX_IN_LOOP,SECTIONS.INVALIDATE_ALL}
- Large response payloads. {auto:GQL.SCHEMA.PAGINATION}
- Memory consumption. {auto:MAGENTO.DB.UNBOUNDED_COLLECTION}
- CPU-intensive operations.
- Large catalog scalability. {auto:MAGENTO.DB.SELECT_ALL_ATTRIBUTES,MAGENTO.DB.UNBOUNDED_COLLECTION}
- Checkout performance. {auto:MAGENTO.QUOTE.COLLECT_TOTALS_REPEATED,MAGENTO.PERF.HTTP_NO_TIMEOUT,MAGENTO.PERF.STOCK_IN_LOOP,MAGENTO.PERF.PRICE_IN_LOOP}
- PDP and PLP performance. {auto:LAYOUT.CACHEABLE_FALSE,TPL.IMG.LAZY,MAGENTO.PERF.STOCK_IN_LOOP,MAGENTO.PERF.PRICE_IN_LOOP,MAGENTO.EAV.CATEGORY_IN_LOOP}

## 29 | php | Magento-specific business functionality
### Product and catalog
- Simple, configurable, bundle, grouped and virtual product compatibility.
- Product visibility.
- Product status.
- Website assignment.
- Store view scope.
- Category assignment.
- Product attributes.
- EAV attribute configuration. {auto:MAGENTO.EAV.CUSTOM_ATTRIBUTE_MODEL}
- Product price calculation.
- Special price.
- Tier price.
- Catalog price rules.
- Inventory availability. {auto:MAGENTO.MSI.LEGACY_STOCK_API}
- Product salability. {auto:MAGENTO.MSI.LEGACY_STOCK_API}
### MSI (Multi-Source Inventory)
- Source configuration.
- Stock configuration.
- Stock-to-sales-channel mapping.
- Reservations. {auto:MAGENTO.MSI.LEGACY_STOCK_API}
- Reservation compensation.
- Salable quantity calculation. {auto:MAGENTO.MSI.LEGACY_STOCK_API}
- Source item quantity.
- Backorders.
- Out-of-stock thresholds.
- Inventory indexing.
- Multi-warehouse scenarios.
- Concurrent order placement.
- Stock deduction and cancellation.
- Inventory consistency.
### Cart and checkout
- Quote lifecycle. {auto:MAGENTO.QUOTE.DIRECT_SAVE}
- Active and inactive quotes.
- Quote item quantity.
- Batch-load products, stock and prices for all cart items; never per item. {auto:MAGENTO.DB.LOAD_IN_LOOP,MAGENTO.PERF.STOCK_IN_LOOP,MAGENTO.PERF.PRICE_IN_LOOP}
- Quote item price.
- Cart totals. {auto:MAGENTO.QUOTE.COLLECT_TOTALS_REPEATED}
- Tax calculation.
- Discount calculation.
- Coupon validation.
- Shipping calculation.
- Payment method validation.
- Order placement.
- Order cancellation.
- Refunds.
- Invoice generation.
- Credit memo generation.
- Concurrent checkout.
- Guest checkout.
- Customer checkout.
- Idempotency.
### Customer
- Customer authentication.
- Customer authorization. {auto:MAGENTO.SECURITY.IDOR}
- Customer groups.
- Customer addresses.
- Customer sessions. {auto:PHP.COOKIE.NATIVE}
- Customer-specific pricing.
- Customer-specific content. {auto:MAGENTO.CACHE.SESSION_IN_BLOCK}
- Customer data privacy. {auto:PHP.LOG.SENSITIVE_DATA}
### Integrations
- ERP integrations.
- PIM integrations.
- Payment gateways.
- Shipping providers.
- CRM integrations.
- Search integrations.
- Mobile app APIs.
- Third-party API authentication. {auto:PHP.HARDCODED_SECRET}
- API timeouts. {auto:MAGENTO.PERF.HTTP_NO_TIMEOUT,MAGENTO.API.TIMEOUT_DISABLED}
- Retry mechanisms. {auto:MAGENTO.API.UNBOUNDED_RETRY,MAGENTO.API.RETRY_NON_IDEMPOTENT}
- Request validation.
- Response validation.
- Duplicate synchronization.
- Data consistency.
- Integration failure recovery.
- A change to pricing, inventory, quote, order or customer functionality can affect multiple Magento subsystems: trace every caller and subscriber of a changed method/event before concluding.

# F | Other files and project-level review

## 30 | composer,json,dockerfile,compose,workflow,shell,nginx,htaccess,gitignore,other,php | Composer, module configuration and infrastructure
### Composer
- Validate composer.json. {auto:COMPOSER.INVALID_JSON,COMPOSER.MODULE_TYPE}
- Validate composer.lock consistency. {auto:COMPOSER.LOCK_MISSING,COMPOSER.LOCK_STALE}
- Check package version constraints. {auto:COMPOSER.LOOSE_CONSTRAINT}
- Check PHP compatibility. {auto:COMPOSER.PHP_CONSTRAINT}
- Check Magento edition compatibility. {auto:COMPOSER.MAGENTO_DEPENDENCY}
- Check dependency conflicts.
- Detect abandoned packages. {tool:composer-audit}
- Detect vulnerable packages. {tool:composer-audit}
- Detect unnecessary dependencies.
- Check autoload configuration. {auto:COMPOSER.MODULE_AUTOLOAD}
- Check PSR-4 namespace mappings. {auto:COMPOSER.MODULE_AUTOLOAD}
- Check package stability configuration. {auto:COMPOSER.STABILITY,COMPOSER.INSECURE_REPO}
- Check third-party library compatibility.
### Module configuration
- registration.php {auto:MODULE.MISSING_FILES,MODULE.REGISTRATION_MISMATCH}
- etc/module.xml {auto:MODULE.NAME_FORMAT}
- composer.json {auto:MODULE.NO_COMPOSER,COMPOSER.MODULE_AUTOLOAD}
- Module dependencies. {auto:MODULE.UNDECLARED_DEPENDENCY}
- Module sequence. {auto:MODULE.UNDECLARED_DEPENDENCY}
- Module naming. {auto:MODULE.NAME_FORMAT}
- Namespace consistency. {auto:MODULE.REGISTRATION_MISMATCH}
- Duplicate module names. {auto:MODULE.REGISTRATION_MISMATCH}
- Incorrect module registration. {auto:MODULE.REGISTRATION_MISMATCH}
### Deployment and infrastructure
- app/etc/config.php {auto:INFRA.CONFIG_SECURITY_MODULE_DISABLED}
- app/etc/env.php (never expose secrets in reports; only checked for being tracked in Git). {auto:SECURITY.SECRET_FILE_TRACKED,INFRA.GITIGNORE_ENV}
- .gitignore {auto:INFRA.GITIGNORE_ENV,INFRA.GITIGNORE_GENERATED}
- .htaccess {auto:NGINX.AUTOINDEX,NGINX.SECURITY_HEADERS}
- nginx.conf {auto:NGINX.SERVER_TOKENS,NGINX.SENSITIVE_PATHS,NGINX.SECURITY_HEADERS}
- Dockerfile {auto:DOCKER.LATEST_TAG,DOCKER.ROOT_USER,DOCKER.SECRET_ENV,DOCKER.ADD_REMOTE}
- docker-compose.yml {auto:COMPOSE.PRIVILEGED,COMPOSE.EXPOSED_DB,COMPOSE.PLAIN_PASSWORD}
- .github/workflows/*.yml {auto:GHA.PULL_REQUEST_TARGET,GHA.SCRIPT_INJECTION,GHA.UNPINNED_ACTION,GHA.SECRET_ECHO}
- Deployment scripts. {auto:DEPLOY.DEVELOPER_MODE,DEPLOY.MISSING_BUILD_STEPS}
- Shell scripts. {auto:SHELL.NO_ERREXIT,SHELL.UNSAFE_RM,INFRA.CURL_PIPE_SHELL}
- Cron configuration. {auto:CRON.INVALID}
- Environment-specific configuration. {auto:DEPLOY.DEVELOPER_MODE}
- File permissions. {auto:INFRA.WORLD_WRITABLE}
- Static content deployment. {auto:DEPLOY.MISSING_BUILD_STEPS}
- Compilation process. {auto:DEPLOY.MISSING_BUILD_STEPS}
- Build and deployment consistency. {auto:COMPOSER.LOCK_STALE}
- Cloud configuration. {auto:INFRA.SECRET_IN_FILE}
- Environment variable handling. {auto:DOCKER.SECRET_ENV}
- Secret management. {auto:INFRA.SECRET_IN_FILE,SECURITY.SECRET_FILE_TRACKED}
### Testing
- PHPUnit unit tests. {auto:MODULE.NO_TESTS}
- Integration tests.
- Functional tests.
- API tests.
- JavaScript tests.
- MFTF tests.
- Edge cases.
- Negative scenarios.
- Regression tests.
- Mocking quality.
- Test isolation.
- Test coverage.
- Missing tests for critical business logic. {auto:MODULE.NO_TESTS}
`;

export const PERSONAS = [
  "Senior Magento Architect",
  "Senior PHP Developer",
  "Magento Backend Specialist",
  "Frontend / JavaScript Architect",
  "Database & Performance Engineer",
  "Security Auditor",
  "DevOps / Cloud Architect",
  "Magento Coding Standards Auditor"
] as const;
