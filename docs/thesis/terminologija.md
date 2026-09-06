# Терминологија рада

> Енглески термин → српски превод → скраћеница → где се први пут уводи.
> Превод се одлучује једном и важи у целом раду. Правило (ментор, 4–5): при
> првом помињању превод + оригинал у загради, нпр. „велики језички модел
> (*Large Language Model*, LLM)“; даље превод, оригинал или скраћеница.
> Имена технологија и производа остају латиницом у оригиналу (Mastra, NestJS,
> PostgreSQL, Mapbox…), као и идентификатори из кода (`requireApproval`).
>
> `tools/lint.py` упозорава ако термин при првом помињању нема оригинал у загради.
> Колона „Уводи се“ се попуњава кад је поглавље написано.

## Агентски системи и LLM

| Енглески | Српски | Скраћеница | Уводи се | Напомена |
|---|---|---|---|---|
| artificial intelligence | вештачка интелигенција | ВИ | 1 | у наслову рада стоји „AI“ латиницом — тако је задато |
| agentic AI system | агентски систем вештачке интелигенције | — | 1 | „агентски систем“ кратко |
| agent | агент | — | 1 | |
| autonomous agent | аутономни агент | — | 2 | |
| intelligent agent | интелигентни агент | — | 2 | класична дефиниција (Russell–Norvig, Wooldridge) |
| environment | окружење | — | 2 | опште |
| large language model | велики језички модел | LLM | 1 | скраћеница LLM латиницом |
| transformer | трансформер | — | 2 | архитектура |
| token | токен | — | 2 | |
| context window | контекстни прозор | — | 2 | |
| prompt | промпт | — | 2 | одомаћено; не „упит“ |
| system prompt | системски промпт | — | 2 | |
| prompt engineering | инжењеринг промптова | — | 2 | |
| chain-of-thought | ланац размишљања | CoT | 2 | |
| reasoning | расуђивање | — | 2 | |
| agent loop / agentic loop | агентска петља | — | 2 | reason → act → observe |
| ReAct | ReAct (расуђивање и деловање) | — | 2 | назив методе остаје |
| planning | планирање | — | 2 | опште |
| orchestration | оркестрација | — | 2 | |
| workflow | ток рада | — | 2 | Anthropic: workflow vs agent |
| multi-agent system | вишеагентски систем | — | 2 | |
| tool | алат | — | 2 | |
| tool use / tool calling | употреба алата / позивање алата | — | 2 | |
| function calling | позивање функција | — | 2 | API-феноменологија, OpenAI 2023 |
| tool definition / schema | дефиниција алата / шема алата | — | 2 | |
| structured output | структурирани излаз | — | 2 | |
| grounding | утемељење (у подацима) | — | 2 | |
| hallucination | халуцинација | — | 2 | |
| memory | меморија | — | 2 | |
| working memory | радна меморија | — | 2 | |
| short-term / long-term memory | краткорочна / дугорочна меморија | — | 2 | |
| episodic / semantic / procedural memory | епизодна / семантичка / процедурална меморија | — | 2 | CoALA |
| conversation thread | нит разговора | — | 2 | у Мастри „thread“ |
| retrieval-augmented generation | проширено генерисање претраживањем | RAG | 2 | |
| embedding | векторска репрезентација (ембединг) | — | 2 | „ембединг“ у загради при првом помињању, даље „ембединг“ |
| vector database | векторска база података | — | 2 | |
| semantic search / semantic recall | семантичка претрага / семантичко присећање | — | 2 | Mastra: semantic recall |
| approximate nearest neighbour | приближно најближи сусед | ANN | 2 | HNSW |
| guardrail | заштитна ограда (guardrail) | — | 2 | први пут превод + оригинал; даље „guardrail“ |
| scope classifier | класификатор опсега | — | 4 | Itinera |
| human-in-the-loop | човек у петљи одлучивања | HITL | 2 | |
| approval (gate) | одобрење (капија одобрења) | — | 2 | |
| bounded autonomy | ограничена аутономија | — | 1 | тема рада |
| transparency | транспарентност | — | 1 | |
| streaming | стриминг (проточни пренос) | — | 3 | „стриминг“ одомаћено |

## Model Context Protocol

| Енглески | Српски | Скраћеница | Уводи се | Напомена |
|---|---|---|---|---|
| Model Context Protocol | Model Context Protocol | MCP | 1 | име протокола се не преводи |
| host | хост | — | 2 | MCP host = апликација |
| client | клијент | — | 2 | |
| server | сервер | — | 2 | |
| transport | транспорт | — | 2 | stdio, Streamable HTTP |
| stdio | стандардни улаз/излаз | stdio | 2 | |
| Streamable HTTP | Streamable HTTP | — | 2 | назив транспорта остаје |
| capability negotiation | преговарање о могућностима | — | 2 | |
| tools / resources / prompts | алати / ресурси / промптови | — | 2 | три примитива сервера |
| resource template | шаблон ресурса | — | 2 | |
| sampling | узорковање (sampling) | — | 2 | клијентска могућност |
| roots | корени (roots) | — | 2 | |
| elicitation | елицитација (тражење уноса од корисника) | — | 2 | |
| tool annotations | анотације алата | — | 2 | readOnlyHint, destructiveHint… |
| structured content | структурирани садржај | — | 2 | |
| notification | обавештење | — | 2 | |
| session | сесија | — | 2 | у 2026-07 уклоњено |
| tool poisoning | тровање алата | — | 2 | |
| prompt injection | убризгавање промпта | — | 2 | |
| indirect prompt injection | индиректно убризгавање промпта | — | 2 | |
| untrusted input | непоуздан улаз | — | 2 | ADR-0005 |
| allowlist | листа дозвољених | — | 4 | |

## Itinera и софтверско инжењерство

| Енглески | Српски | Скраћеница | Уводи се | Напомена |
|---|---|---|---|---|
| travel profile | профил путника | — | 1 | назив MCP сервера `travel-profile` остаје |
| travel supply | туристичка понуда | — | 4 | назив сервера `travel-supply` |
| itinerary | план путовања | — | 1 | |
| stay | смештај | — | 4 | опште |
| activity | активност | — | 4 | опште |
| booking | резервација | — | 4 | опште |
| hold | привремена резервација (hold) | — | 4 | |
| option selection | избор опције | — | 4 | |
| suspend / resume | суспендовање / наставак (извршења) | — | 4 | Mastra suspend/resume |
| seam | шав (SupplySource) | — | 4 | интерфејс за замену симулиране понуде |
| seeded deterministic generator | детерминистички генератор са семеном | — | 4 | |
| backend / frontend | серверски / клијентски део | — | 3 | „бекенд“/„фронтенд“ дозвољено у загради |
| single-page application | једнострана веб апликација | SPA | 3 | |
| REST API | REST API | — | 3 | |
| endpoint | крајња тачка | — | 3 | |
| access / refresh token | приступни / освежавајући токен | — | 4 | |
| middleware | међуслој (middleware) | — | 3 | |
| dependency injection | убризгавање зависности | DI | 3 | |
| object-relational mapping | објектно-релационо мапирање | ORM | 3 | |
| migration | миграција (базе) | — | 3 | |
| schema | шема | — | 3 | |
| unit / end-to-end test | јединични / end-to-end тест | — | 5 | |
| deployment | деплој (постављање у продукцију) | — | 3 | „деплој“ одомаћено |
| latency | латенција | — | 5 | |
| throughput | пропусност | — | 5 | |
| overhead | додатни трошак (overhead) | — | 5 | |
| accuracy | тачност | — | 5 | |
| false positive / negative | лажно позитиван / негативан | — | 5 | |
| rate limit | ограничење броја захтева | — | 5 | |
| observability / tracing | посматрљивост / трасирање | — | 3 | |
