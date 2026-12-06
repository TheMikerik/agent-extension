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
| `watcher` | Sleduje `~/.claude/projects` rekurzivně, hlásí změněné soubory. Doplňkově polling (fs.watch na macOS není vždy spolehlivý). |
| `parser` | Čte jsonl inkrementálně od posledního byte offsetu, ignoruje neúplné poslední řádky, vrací události (assistant zpráva s usage, tool_use, ...). |
| `store` | Stav po agentech: tokeny, cena, aktuální činnost, čas začátku a poslední aktivity, stav. |
| `pricing` | Tabulka cen za 1M tokenů podle modelu (input, output, cache read, cache write 5m / 1h). Konfigurovatelná, ceny je potřeba hlídat ručně. |
| `limits` | Odhad využití limitu Pro (viz 6). |
| `panel` | Otevření webview tabu v editoru (`createWebviewPanel`), posílání snapshotů, obnova při znovuotevření. |

Rozšíření běží v každém okně VS Code zvlášť, ale zobrazuje vždy agenty ze všech projektů. Pro jednoduchost má každé okno vlastní watcher (stav je jen čtení, nic se nesdílí).

## 4. Zdroje dat (jen čtení)

Transkripty: `~/.claude/projects/<cesta-projektu-s-pomlčkami>/<sessionId>.jsonl`. Ověřeno na reálných souborech:

- Řádek = JSON objekt s `type` (`user`, `assistant`, `system`, `attachment`, `ai-title`, ...), `timestamp`, `sessionId`, `cwd`, `gitBranch`, `isSidechain`, `uuid`, `parentUuid`.
- `type: "assistant"`: `message.model`, `message.stop_reason`, `message.content[]` (bloky `thinking`, `text`, `tool_use` s `name` a `input`) a `message.usage`:
  `input_tokens`, `output_tokens`, `cache_read_input_tokens`, `cache_creation_input_tokens`, `cache_creation.ephemeral_5m_input_tokens` / `ephemeral_1h_input_tokens`.
- `ai-title` nese název session (možné využít jako popisek).
- Subagenti: samostatné soubory `<projekt>/<sessionId>/subagents/*.jsonl`. Formát předpokládáme stejný **[ověřit]**, vazba na rodiče je dána adresářem.
- Počet jsonl souborů je velký a jedna session roste do tisíců řádků. Proto se nikdy nečte celý soubor opakovaně, jen přírůstek.

Formát je interní a nedokumentovaný, může se mezi verzemi Claude Code změnit. Parser proto musí být tolerantní (neznámé typy a chybějící pole ignoruje) a pokrytý testy na vzorových řádcích.

## 5. Stav agenta (heuristiky)

Agent je **běžící**, pokud jeho jsonl byl změněn za posledních ~30 s nebo má rozpracované volání nástroje (poslední assistant zpráva má `tool_use` bez výsledku). Po delší nečinnosti je **idle**, po 5 minutách bez aktivity zmizí. **[ověřit]** prahy na reálném provozu.

Činnost podle posledního `tool_use`:

| Nástroj | Stav / zobrazení |
|---|---|
| `Read`, `Grep`, `Glob` | čte soubory (soubor z `input.file_path`) |
| `Edit`, `Write`, `NotebookEdit` | píše kód (soubor z `input.file_path`) |
| `Bash` | spouští příkaz |
| `Task` / `Agent` | spouští subagenta |
| jen `thinking` | přemýšlí |
| `stop_reason: end_turn` | hotovo / čeká na uživatele |

Čekání na schválení (permission prompt) se v MVP nerozlišuje.

## 6. Metriky

- **Tokeny**: součet usage z assistant zpráv (zvlášť input, output, cache). Zpráva se započítá jednou, deduplikace podle `message.id` **[ověřit]**, protože jedna odpověď může být zapsána na více řádků.
- **Cena**: tokeny × ceny z tabulky `pricing`. Jde o odhad, předplatné Pro se neúčtuje podle tokenů, cena slouží jako srovnávací metrika.
- **Doba běhu**: od prvního záznamu session do poslední aktivity.
- **Context window**: `input_tokens + cache_read + cache_creation` poslední assistant zprávy vůči maximu modelu (výchozí 200k, konfigurovatelné).
- **Odhad limitu (MVP)**: součet tokenů za posledních 5 hodin napříč všemi agenty vůči nastavitelnému rozpočtu pro Pro. Rozpočet je hrubý odhad, přesné číslo lokálně k dispozici není. Přesnější zdroj (neoficiální endpoint) je možné přidat později jako volitelný, bez záruky stability.

## 7. Bezpečnost a soukromí

- Žádné zápisy do `~/.claude`, žádné hooks v MVP.
- Žádná síť, žádná telemetrie. Obsah transkriptů se nikam neposílá, webview dostává jen agregované hodnoty (názvy souborů, čísla), ne texty zpráv.
- Webview s přísnou CSP a `localResourceRoots` omezeným na složku rozšíření.

## 8. Rozhodnutí

| Rozhodnutí | Důvod |
|---|---|
| Jen čtení transkriptů, bez hooks | Nic neměnit v uživatelově konfiguraci. Hooks lze přidat později jako přesnější zdroj stavu. |
| Čisté TS + canvas, bez frameworku | Pixelart a jednoduchá scéna framework nepotřebují. |
| Tab v editoru, ne panel dole | Volba uživatele pro MVP. `WebviewView` v panelu lze doplnit později. |
| esbuild | Rychlé a jednoduché. |
| Testy jen parseru | Je to nejkřehčí část kvůli nedokumentovanému formátu. |
| Odhad limitu z lokálních dat | Přesné číslo lokálně není. |

## 9. Struktura repozitáře (plán)

```
src/            extension host
webview/        scéna a UI
test/           testy parseru
package.json
esbuild.mjs
CLAUDE.md
DOKUMENTACE.md
```

## 10. Otevřené otázky

- Přesné prahy stavů běží / idle / hotovo.
- Deduplikace usage a chování u subagentů.
- Rozpočet pro odhad limitu Pro a jak ho kalibrovat.
- Finální název (zatím "agent extension").
- Publikace (Marketplace / Open VSX): zatím jen lokálně.
