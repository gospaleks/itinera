<!--
Sažetak (srpski) + abstract (engleski) + ključne reči. Do ~500 reči / 1 strana
svaki. Napisan poslednji (09.09.2026, sesija 5), jezički prolaz istog dana.
Humanizacija teksta po primedbama mentora (17.09.2026): bez dugih crta, kraće
rečenice, brojke navedene jednoznačno (odnos i razlika vezani za isti pridev).
Konkretno: šta je urađeno, kojim metodama, doprinosi. Sažetak se čita prvi,
zajedno sa uvodom, pa se drži strože nego ostatak teksta.
Odluka (Aleksandar, 09.09.): šest ključnih reči — pet postojećih plus
„евалуација".
Ovaj fajl build.py ubacuje u prednji deo template-a: pasusi ispod „## Сажетак"
i „## Abstract", poslednji pasus svake sekcije su ključne reči.
-->
## Сажетак

У раду је описано пројектовање, имплементација и евалуација агентског система за
планирање путовања заснованог на великом језичком моделу и протоколу Model
Context Protocol (MCP). Систем, назван Itinera, на основу једне реченице
корисника прави план путовања по данима, са локацијама, временима и проценом
трошкова у односу на буџет. План се чува, а смештај се може и резервисати, у
симулираном облику. Већину алата агент добија у току извршавања са спољних MCP
сервера, а систем и сам нуди сопствене MCP сервере са алатима, ресурсима и
промптовима.

Основна идеја рада је да људску контролу обезбеђује извршно окружење, а не
упутство дато моделу. Контрола је остварена на два нивоа. Пре сваке радње која
мења сачуване податке извршење се зауставља и чека одобрење корисника. Када
постоји више равноправних могућности, систем нуди опције и чека да корисник
изабере једну. Систем је реализован као веб апликација. Серверски део је
развијен у радном оквиру NestJS, агентска петља у радном оквиру Mastra, а подаци
се чувају у бази PostgreSQL. Серверски део покривен је са 981 аутоматским
тестом.

Поступак евалуације записан је пре него што су мерења изведена. Латенција је
мерена на нивоу позива алата, над истим сервисом коме се приступа на два начина,
нативним REST позивом и преко MCP-а, тако да је транспорт једина променљива.
Цена у токенима мерена је по итерацији разговора, на основу броја токена који
пријављује провајдер модела. Тачност механизма који агента задржава у домену
путовања мерена је на двојезичном скупу означених примера.

Мерења показују да је позив истог сервиса преко MCP-а спорији од нативног позива
око 3,6 пута, односно за око 78 ms. Сваки алат добијен преко протокола повећава
улаз модела за око 594 токена у свакој итерацији разговора. Код серијализоване
дефиниције алата на један токен долази 1,57 знакова, а не 4,0, колико се обично
претпоставља, па објављене процене трошка алата у токенима треба схватити као
доњу границу. Механизам за задржавање агента у домену путовања исправно је
обрадио 35 од 36 примера. Поред мерења, рад наводи и три налаза о коришћеном
агентском радном оквиру, до којих се дошло читањем кода самог радног оквира, а
не његове документације. Сваки од њих утицао је на по једну пројектну одлуку.

**Кључне речи:** агентски системи, велики језички модели, Model Context
Protocol, планирање путовања, људска контрола, евалуација

## Abstract

This thesis presents the design, implementation and evaluation of an agentic
travel-planning system based on a large language model and the Model Context
Protocol (MCP). The system, named Itinera, turns a single sentence from the user
into a day-by-day itinerary with places, times and a cost estimate against the
stated budget. The itinerary is stored, and accommodation can be booked in a
simulated form. Most of the agent's tools are obtained at run time from
third-party MCP servers, while the system also offers its own MCP servers with
tools, resources and prompts.

The central idea is that human control should be enforced by the execution
environment rather than by instructions given to the model. Control is
implemented at two levels. Before any action that changes stored data, execution
is suspended until the user approves it. When several options are equally valid,
the system presents them and waits for the user to choose one. The system is
implemented as a web application: the server side is built with the NestJS
framework, the agent loop with the Mastra framework, and the data is stored in a
PostgreSQL database. The server side is covered by 981 automated tests.

The evaluation procedure was written down before any measurements were taken.
Latency was measured at the level of a single tool call, over the same service
accessed in two ways, through a native REST call and through MCP, so that the
transport is the only variable. Token cost was measured per conversation turn,
using the token count reported by the model provider. The accuracy of the
mechanism that keeps the agent within the travel domain was measured on a
bilingual labelled set.

The measurements show that calling the same service over MCP is about 3.6 times
slower than the native call, or slower by about 78 ms, and that every tool
obtained over the protocol adds about 594 input tokens to each conversation
turn. A serialised tool definition yields 1.57 characters per token rather than
the commonly assumed 4.0, so published estimates of tool cost in tokens should
be treated as lower bounds. The domain-scoping mechanism handles 35 of 36
labelled cases correctly. In addition to the measurements, the thesis reports
three findings about the agent framework in use, obtained by reading the
framework's code rather than its documentation. Each of them changed one design
decision.

**Keywords:** agentic systems, large language models, Model Context Protocol,
travel planning, human-in-the-loop, evaluation
