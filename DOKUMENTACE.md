# Dokumentace: agent-extension

Stav: návrh před implementací (MVP). Body označené **[ověřit]** jsou předpoklady, které je potřeba potvrdit při implementaci.

## 1. Co to je

Rozšíření pro VS Code a Cursor, které v editorovém tabu zobrazuje pixelartovou RPG scénu. Každý běžící agent Claude Code (napříč všemi projekty) je hrdina bojující s monstrem. Rozšíření jen pozoruje, nic neovládá.

Cíl MVP: přehled běžících agentů, jejich aktivita, tokeny, cena, délka běhu, context window a odhad využití limitu plánu Pro. Platforma: macOS.

## 2. Koncept scény

- Jeden agent = jeden hrdina, subagenti = další menší hrdinové u svého rodiče.
- Scéna má dvě zóny: **bojiště** (aktivní agenti) a **tábor / hospoda** (nečinní agenti sedí u ohně nebo u stolu). Když agent začne pracovat, vyrazí z tábora na bojiště, když skončí, vrátí se do tábora. Stav idle tak není jen stojící postava.
- Jedno monstrum na bojišti. Každá assistant zpráva = úder; nad hrdinou vyletí číslo s tokeny dané zprávy.
- U každého hrdiny karta: název (Agent 1, 2, ...), projekt, aktuální soubor nebo činnost, tokeny, cena, doba běhu, context window (progress bar).
- Souhrn nahoře: počet běžících agentů, celkové tokeny, odhad zbývajícího limitu.
- Přehled "damage": kolik tokenů každý agent během souboje způsobil, roste, dokud je aktivní.
- Statistiky (záložka nebo sekce): tokeny a cena dnes / týden, podle projektu.
- Stavy hrdiny: idle (tábor), přemýšlí, píše kód, čte soubory, spouští příkazy, čeká na schválení, hotovo, chyba, spí (tábor).
- Dokončený agent zůstane viditelný 5 minut, nejdřív v táboře, a pak zmizí.
- Možné později (zatím mimo MVP): monstrum jako vizualizace limitu (HP = zbývající limit), dungeon s místnostmi podle projektů, levelování hrdinů, replay session.
- Barvy podle tématu VS Code (CSS proměnné). Sprity v MVP generované kódem (SVG / pixelové matice), později případně AI.

## 3. Architektura

```
~/.claude/projects/**/*.jsonl
        |  (fs.watch + polling)
        v
   Watcher --> Parser (inkrementální) --> Store (stav agentů)
                                              |
                          Pricing + Limits ---+--> postMessage
                                                        v
                                           Webview (canvas scéna)
```

Dvě části, bundlované esbuildem zvlášť:

- **Extension host** (`src/`, Node): sleduje soubory, parsuje, drží stav, počítá cenu a odhad limitů, posílá snapshoty webview.
- **Webview** (`webview/`, prohlížeč): čisté TypeScript + canvas bez frameworku. Přijímá snapshoty a vykresluje scénu a UI.

Moduly extension hostu:

| Modul | Úkol |
|---|---|
| `watcher` | Sleduje `~/.claude/projects` rekurzivně (`fs.watch`) a každé 2 s projde adresáře (polling jako záloha). Soubor se čte jen při změně `mtime`. Soubory starší než 24 h se nečtou, dokud se nezmění; pak se načtou celé od začátku. Hlavní session `<projekt>/<sessionId>.jsonl`, subagenti `<projekt>/<sessionId>/subagents/agent-<id>.jsonl`. Počáteční načtení ~130 ms. |
| `parser` | Čte jsonl inkrementálně od posledního byte offsetu, ignoruje neúplné poslední řádky, vrací události `meta`, `usage` (deduplikované podle `message.id`), `tool` (s `filePath`), `thinking`, `prompt`, `interrupted`, `title`. |
| `store` | Stav po agentech: tokeny, kontext, aktuální nástroj a soubor, projekt (název složky prvního `cwd`), čas začátku a poslední aktivity, stav. Identita z cesty: hlavní agent má `id = sessionId`, subagent `id = agentId` a `parentId = sessionId`. Jména "Agent N" se přidělují nejnižším volným číslem podle času startu a drží, dokud je agent viditelný. Cena přibude ve fázi 4. |
| `pricing` | Tabulka cen za 1M tokenů a kontextového okna podle modelu (input, output, cache read, cache write 5m / 1h, příplatek za dlouhý prompt u Haiku). Ceny je potřeba hlídat ručně v kódu. Neznámý model dostane cenu aktuálního modelu stejné rodiny (fable / opus / sonnet / haiku, jinak Opus), okno 200k a příznak odhadu. |
| `limits` | Čisté funkce: součty za 5h okno limitu, dnes, 7 dní a podle projektu (viz 6). Store drží záznam každé assistant zprávy (čas, projekt, tokeny, cena) za posledních 7 dní. |
| `panel` | Otevření webview tabu v editoru (`createWebviewPanel`), posílání snapshotů, obnova při znovuotevření. |

Moduly webview:

| Modul | Úkol |
|---|---|
| `main` | Canvas scény, `ResizeObserver` (backing store = logické rozlišení 320×180 × celé číslo, takže pixely zůstanou ostré), smyčka `requestAnimationFrame` ~30 fps jen při viditelném tabu (`visibilitychange`), přenačtení barev při změně tématu (`MutationObserver` na `class`/`style` u `body`). Pod scénou zatím textový výpis z fáze 5. |
| `scene` | Hrdinové, monstrum, oheň, létající čísla. Rozložení: tábor vlevo (hrdinové v elipse kolem ohně), bojiště vpravo (řady po 4 před monstrem), subagent stojí za rodičem, pokud jsou ve stejné zóně. Hrdina chodí k cíli rychlostí 45 px/s. Činnost podle `currentTool`: čte (Read, Grep, Glob, web), píše (Edit, Write), příkaz (ostatní nástroje), přemýšlí (žádný nástroj, Task/Agent). Nečinný déle než 60 s spí. |
| `sprites` | Pixelové matice (řádky znaků, znak = klíč palety), automatický obrys, cache vykreslených obrázků podle klíče (maže se při změně tématu). |

Rozšíření běží v každém okně VS Code zvlášť, ale zobrazuje vždy agenty ze všech projektů. Pro jednoduchost má každé okno vlastní watcher (stav je jen čtení, nic se nesdílí).

## 4. Zdroje dat (jen čtení)

Transkripty: `~/.claude/projects/<cesta-projektu-s-pomlčkami>/<sessionId>.jsonl`. Ověřeno na reálných souborech:

- Řádek = JSON objekt s `type` (`user`, `assistant`, `system`, `attachment`, `ai-title`, ...), `timestamp`, `sessionId`, `cwd`, `gitBranch`, `isSidechain`, `uuid`, `parentUuid`.
- `type: "assistant"`: `message.model`, `message.stop_reason`, `message.content[]` (bloky `thinking`, `text`, `tool_use` s `name` a `input`) a `message.usage`:
  `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens`.
- `ai-title` nese název session (možné využít jako popisek).
- Jedna odpověď API (`message.id`) se zapisuje na **více řádků**, každý řádek nese právě jeden blok obsahu (`thinking`, `text` nebo `tool_use`). `usage` i `stop_reason` jsou na všech řádcích stejné, proto se usage počítá jen z prvního řádku daného `message.id` (ověřeno: ~50 % assistant řádků jsou duplicity se shodným usage).
- Subagenti (ověřeno): `<projekt>/<sessionId>/subagents/agent-<agentId>.jsonl` a vedle něj `agent-<agentId>.meta.json` (`agentType`, `description`, `toolUseId` volání v rodiči, `model`, `finished`). Řádky mají stejný formát jako hlavní session, navíc `agentId` a `isSidechain: true`; `sessionId` je ID rodičovské session. Vazba na rodiče je tedy dána adresářem i `sessionId`.
- Další typy řádků (`data-flow-records`, `api-request*`, `file-history-*`, `queue-operation`, `session-owner`, `last-prompt`, `system` se `subtype: stop_hook_summary`, ...) parser ignoruje.
- `cost-state`: Claude Code sám zapisuje průběžnou cenu a tokeny podle modelu (to, co ukazuje `/cost`). Nepoužíváme ho jako zdroj: zahrnuje i API volání, která v transkriptu nejsou (generování názvu přes Haiku, pomocná volání hlavního modelu, nejspíš klasifikátor oprávnění), a zapisuje se jen občas. Slouží ale k ověření cen: z jeho záznamů vychází přesně (chyba 0) ceník Opus 5.5 a Sonnet 5.5 v `pricing`. Součet z transkriptu vychází o 4 až 12 % nižší než `cost-state` (ověřeno na 3 sessions), je to tedy spodní odhad.
- Počet jsonl souborů je velký a jedna session roste do tisíců řádků. Proto se nikdy nečte celý soubor opakovaně, jen přírůstek.

Formát je interní a nedokumentovaný, může se mezi verzemi Claude Code změnit. Parser proto musí být tolerantní (neznámé typy a chybějící pole ignoruje) a pokrytý testy na vzorových řádcích.

## 5. Stav agenta (heuristiky)

Stav se počítá z obsahu transkriptu (ověřeno na reálných datech), ne z času změny souboru:

- **Tah se otevře** událostí `prompt`: uživatelský řádek s textem, který napsal uživatel. Nepočítá se `tool_result`, řádky s `isMeta` a text začínající `<` (systémové připomínky, výstup lokálních slash příkazů). Assistant řádky tah znovu neotevírají, protože po `end_turn` často následuje další řádek téže zprávy.
- **Tah pokračuje**, dokud nová assistant zpráva (nové `message.id`) má `stop_reason: "tool_use"`.
- **Tah skončí**: zpráva s jiným `stop_reason` (`end_turn`, `stop_sequence`, ...), uživatelský řádek začínající `[Request interrupted by user` (i `... for tool use]`), nebo u subagenta volání nástroje `SubagentHandback` (subagenti tak končí místo `end_turn`). Řádek `system` / `stop_hook_summary` po konci tahu se ignoruje.

Stavy (`src/store.ts`):

- **working** (bojiště): tah je otevřený a poslední záznam není starší než 10 minut. Dlouhý příkaz nebo čekání na schválení do souboru nic nepíše, proto je limit velkorysý. Delší ticho při otevřeném tahu znamená opuštěnou session (pád, zavřený terminál).
- **idle** (tábor): tah skončil, nebo je opuštěný.
- **skrytý**: idle a poslední záznam starší než 5 minut. Agent se ze snapshotu vynechá a jeho jméno se uvolní. Když session znovu ožije, objeví se znovu (s novým jménem a se součty od začátku session).

Časy se berou z `timestamp` záznamů, ne z hodin při čtení, takže počáteční načtení a živé sledování dávají stejný výsledek. Stav se přepočítává při každém snapshotu (1× za sekundu), žádné časovače pro přechody nejsou potřeba. **[ověřit]** prahy v reálném provozu (fáze 8).

Činnost podle posledního `tool_use`:

| Nástroj | Stav / zobrazení |
|---|---|
| `Read`, `Grep`, `Glob` | čte soubory (soubor z `input.file_path`) |
| `Edit`, `Write`, `NotebookEdit` | píše kód (soubor z `input.file_path`) |
| `Bash` | spouští příkaz |
| `Task` / `Agent` | spouští subagenta |
| jen `thinking` | přemýšlí |
| `stop_reason: end_turn` nebo přerušení | hotovo / čeká na uživatele |

Čekání na schválení (permission prompt) se v MVP nerozlišuje.

## 6. Metriky

- **Tokeny**: součet usage z assistant zpráv (zvlášť input, output, cache read, cache write 5m / 1h). Zpráva se započítá jednou podle `message.id` (ověřeno, viz sekce 4). Ověřeno na reálné session: součet z parseru sedí přesně s ručním součtem.
- **Cena**: tokeny × ceny z tabulky `pricing`, počítá se po zprávách (příplatek za dlouhý prompt závisí na velikosti jedné zprávy). Jde o odhad API ceny, předplatné Pro se neúčtuje podle tokenů, cena slouží jako srovnávací metrika. Ceník (USD / 1M tokenů):

  | Model | input | output | cache read | cache write 5m | cache write 1h | zdroj |
  |---|---|---|---|---|---|---|
  | `claude-opus-5-5` | 4 | 20 | 0,20 | 5 | 8 | ověřeno z `cost-state` |
  | `claude-sonnet-5-5` | 2 | 10 | 0,10 | 2,5 | 4 | ověřeno z `cost-state` |
  | `claude-fable-5-2` | 8 | 40 | 0,20 | 10 | 16 | dokumentace, cache write dopočten (1,25× a 2× input) |
  | `claude-haiku-5-5` | 0,10 | 0,50 | 0,01 | 0,125 | 0,20 | dokumentace, cache dopočtena; prompt nad 100k tokenů 5× dráž **[ověřit]** |

- **Doba běhu**: od prvního záznamu session do poslední aktivity.
- **Context window**: `input + cache read + cache write` poslední assistant zprávy vůči oknu modelu (aktuální modely 1M, neznámé 200k). Nastavení `agentExtension.contextWindowTokens` (0 = podle modelu) ho přepíše.
- **Počítané tokeny** v souhrnech (limit, dnes, 7 dní, projekty): `input + output + cache write`, **bez cache read**. Čtení z cache je 10 až 20× levnější a jinak by úplně přebilo ostatní (jedna delší session přečte desítky milionů tokenů z cache). Karta agenta ukazuje všechny složky zvlášť.
- **Odhad limitu (MVP)**: počítané tokeny za posledních 5 hodin (klouzavé okno) napříč všemi agenty vůči nastavení `agentExtension.limitBudgetTokens` (výchozí 4M). Výchozí hodnota vychází z nejvyššího 5h okna v historii uživatele (3,8M) a je to hrubý odhad, přesné číslo lokálně k dispozici není. Kalibrace ve fázi 8. Přesnější zdroj (neoficiální endpoint) je možné přidat později jako volitelný, bez záruky stability.
- **Statistiky**: dnes (od půlnoci místního času) a 7 dní, celkem a podle projektu, z `timestamp` zpráv. Watcher proto při startu čte soubory změněné za posledních 7 dní (u uživatele ~75 souborů, 180 MB, ~0,5 s).

## 7. Bezpečnost a soukromí

- Žádné zápisy do `~/.claude`, žádné hooks v MVP.
- Žádná síť, žádná telemetrie. Obsah transkriptů se nikam neposílá, webview dostává jen agregované hodnoty (čísla, cesty k souborům, název projektu a vygenerovaný název session `ai-title`), ne texty zpráv. `cwd` a `sessionId` se do webview neposílají.
- Webview s přísnou CSP a `localResourceRoots` omezeným na složku rozšíření.

## 8. Rozhodnutí

| Rozhodnutí | Důvod |
|---|---|
| Jen čtení transkriptů, bez hooks | Nic neměnit v uživatelově konfiguraci. Hooks lze přidat později jako přesnější zdroj stavu. |
| Čisté TS + canvas, bez frameworku | Pixelart a jednoduchá scéna framework nepotřebují. |
| Tab v editoru, ne panel dole | Volba uživatele pro MVP. `WebviewView` v panelu lze doplnit později. |
| esbuild | Rychlé a jednoduché. |
| Watcher se spouští při aktivaci rozšíření | Rozšíření se aktivuje až příkazem "Agent Extension: Open" (`activationEvents` prázdné), do té doby nic nesleduje. Po zavření tabu watcher běží dál (znovuotevření je okamžité). |
| Vše v tabu editoru, žádný Output channel | Přání uživatele: přehled jako běžný tab (jako otevřený soubor), nic v panelu dole. Ladicí výpis z fáze 3 byl odstraněn. |
| Snapshot jen při změně | Host posílá celý snapshot (`src/types.ts`) do 250 ms po nových datech a 1× za sekundu kvůli časovým přechodům stavů, ale jen když se obsah liší. Uplynulé časy si webview počítá sám každou sekundu. Po načtení webview pošle `ready` a dostane aktuální stav. |
| Testy parseru, pricingu a okna limitu | Parser je nejkřehčí kvůli nedokumentovanému formátu, výpočty ceny a oken jsou čisté funkce, které se snadno pokazí a snadno testují. Store a watcher se ověřují ručně na reálných datech. |
| Testy přes `node:test` + `--experimental-strip-types` | Žádná další závislost, Node spouští TS přímo. Kód v `src/` proto nesmí používat TS syntaxi, kterou strip-types nepodporuje (parameter properties, `enum`, `namespace`). |
| Parser: řádek → seznam událostí | Jeden řádek může nést víc informací (meta + usage + nástroj). `parseLine` je čistá funkce a nikdy nevyhodí výjimku; `TranscriptReader` drží byte offset a sadu viděných `message.id`. |
| Inkrementální čtení po bajtech | Offset se posune jen za poslední `\n`, neúplný řádek (i rozseknutý UTF-8 znak) se přečte celý příště. Když se soubor zmenší, čte se od začátku. |
| Odhad limitu z lokálních dat | Přesné číslo lokálně není. |
| Úder = přírůstek výstupních tokenů | Webview porovná `tokens.output` agenta s minulým snapshotem; přírůstek je jeden úder (číslo nad monstrem). Víc zpráv v jednom snapshotu (throttle 250 ms) se sloučí do jednoho úderu. Při prvním snapshotu se nic nespouští. |
| Monstrum zatím dekorativní | 12 HP, každý úder ubere 1, po porážce zabliká a za 2,5 s se objeví nové v jiné barvě. Vazba na limit je mimo MVP. |
| Barvy scény z tématu | Pozadí, zem, text a barvy hrdinů, monster a ohně z `--vscode-*` (hlavně `charts-*`); kůže, vlasy, kov a obrys jsou pevné, aby pixelart fungoval ve světlém i tmavém tématu. |

## 9. Struktura repozitáře (plán)

```
src/            extension host
webview/        scéna a UI
test/           testy parseru (`parser.test.ts`) a anonymizované vzorky v `test/fixtures/`
package.json
esbuild.mjs
CLAUDE.md
DOKUMENTACE.md
```

## 10. Otevřené otázky

- Přesné prahy stavů běží / idle / hotovo.
- Rozpočet pro odhad limitu Pro a jak ho kalibrovat.
- Finální název (zatím "agent extension").
- Publikace (Marketplace / Open VSX): zatím jen lokálně.
