<!--
Sažetak (srpski) + abstract (engleski) + ključne reči. Do ~500 reči / 1 strana
svaki. Napisan poslednji (09.09.2026, sesija 5), jezički prolaz istog dana.
Konkretno: šta je urađeno, kojim metodama, doprinosi. Sažetak se čita prvi,
zajedno sa uvodom, pa se drži strože nego ostatak teksta.
Odluka (Aleksandar, 09.09.): šest ključnih reči — pet postojećih plus
„евалуација".
Ovaj fajl build.py ubacuje u prednji deo template-a: pasusi ispod „## Сажетак"
i „## Abstract", poslednji pasus svake sekcije su ključne reči.
-->
## Сажетак

Рад описује пројектовање, имплементацију и евалуацију агентског система за
планирање путовања, заснованог на великом језичком моделу и протоколу Model
Context Protocol (MCP). Систем, назван Itinera, из једне реченице корисника
саставља план путовања по данима — са локацијама, временима и проценом трошка у
односу на буџет — чува га и омогућава симулирану резервацију смештаја. Већина
алата стиже агенту у току извршавања, преко туђих MCP сервера, док систем и сам
излаже сопствене MCP сервере са алатима, ресурсима и промптовима.

Носећа замисао рада јесте да људска контрола буде својство извршног окружења, а
не упутство моделу. Изведена је на два нивоа: пред сваком радњом која мења
сачуване податке извршење се суспендује и чека одобрење корисника, а када
постоји више равноправних могућности, систем понуди опције и стане док корисник
не изабере једну. Систем је реализован као веб апликација: серверски део почива
на радном оквиру NestJS, агентска петља на радном оквиру Mastra, а подаци на
бази PostgreSQL. Серверски део покривен је са 981 аутоматским тестом.

Евалуација је изведена по поступку записаном пре него што су добијени бројеви.
Латенција се мери на граници алата, над истим сервисом досегнутим на два начина
— нативним REST позивом и преко MCP-а — чиме транспорт остаје једина
променљива. Цена у токенима мери се на нивоу итерације, бројем који пријављује
сам провајдер модела. Тачност механизма који агента задржава у домену путовања
мери се двојезичним означеним скупом.

Мерења показују да исти сервис досегнут преко MCP-а кошта око 3,6 пута више по
позиву, односно око 78 ms, и да сваки алат који стиже преко протокола троши око
594 улазна токена у свакој итерацији разговора. Серијализована
дефиниција алата даје 1,57 знакова по токену, уместо уобичајено претпостављених
4,0, због чега објављене процене трошка алата у токенима треба читати као доњу
границу. Механизам за задржавање у домену тачан је у 35 од 36 случајева
означеног скупа. Уз мерења, рад наводи и три налаза о коришћеном агентском
радном оквиру, до којих се дошло читањем инсталираног кода; сваки од њих
променио је по једну пројектну одлуку.

**Кључне речи:** агентски системи, велики језички модели, Model Context Protocol, планирање путовања, људска контрола, евалуација

## Abstract

This thesis presents the design, implementation and evaluation of an agentic
travel-planning system based on a large language model and the Model Context
Protocol (MCP). The system, named Itinera, turns a single sentence from the user
into a day-by-day itinerary — with places, times and a cost estimate against the
stated budget — stores it, and supports a simulated accommodation booking. Most
of the agent's tools arrive at run time, from third-party MCP servers, while the
system itself also exposes its own MCP servers with tools, resources and prompts.

The guiding idea is that human control should be a property of the execution
environment rather than an instruction to the model. It is realised at two
levels: before any action that changes stored data the run is suspended and waits
for the user's approval, and whenever several options are equally valid the
system presents them and stops until the user picks one. The system is
implemented as a web application: the server side rests on the NestJS framework,
the agent loop on the Mastra framework, and the data on a PostgreSQL database.
The server side is covered by 981 automated tests.

The evaluation follows a procedure written down before any numbers were
obtained. Latency is measured at the tool boundary, over the same service reached
in two ways — through a native REST call and through MCP — which leaves the
transport as the only variable. Token cost is measured per turn, using the count
reported by the model provider itself. The accuracy of the mechanism that keeps
the agent within the travel domain is measured on a bilingual labelled set.

The measurements show that the same service reached over MCP costs about 3.6
times as much per call — some 78 ms more — and that every tool arriving over the
protocol consumes about 594 input tokens per turn. A serialised tool definition
yields 1.57 characters per token rather than the commonly assumed 4.0, which
means that published estimates of tool cost in tokens should be read as lower
bounds. The domain-scoping mechanism is correct in 35 of 36 labelled cases.
Alongside the measurements, the thesis reports three findings about the agent
framework in use, obtained by reading its installed code; each of them changed a
design decision.

**Keywords:** agentic systems, large language models, Model Context Protocol, travel planning, human-in-the-loop, evaluation
