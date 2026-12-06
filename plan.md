# Plán vývoje (MVP)

Postup po krocích. Každý krok má kritérium "hotovo", které se ověří, než se jde dál. Odškrtávej `[x]` průběžně.

## Fáze 0: Příprava

- [x] `git init`, `.gitignore` (node_modules, dist, *.vsix), licence MIT
- [x] Repo na GitHubu (`gh repo create`), první commit s CLAUDE.md, DOKUMENTACE.md, plan.md
- [x] Ověřit Node a npm (`node -v`), nainstalovat `@types/vscode`, `typescript`, `esbuild`, `@vscode/vsce`

**Hotovo, když:** repo je na GitHubu a `npm install` projde.

## Fáze 1: Kostra extension

- [x] `package.json`: `name`, `publisher` (placeholder), `engines.vscode`, `main`, příkaz `agentExtension.open` ("Agent Extension: Open")
- [x] `tsconfig.json`, `esbuild.mjs` (bundle `src/extension.ts` do `dist/extension.js`, `webview/main.ts` do `dist/webview.js`), skripty `build`, `watch`
- [x] `src/extension.ts`: registrace příkazu
- [x] `src/panel.ts`: `createWebviewPanel` v editoru, CSP, `localResourceRoots`, jedna instance (druhé spuštění panel jen zobrazí)
- [x] `webview/main.ts` + HTML šablona: zatím jen text "Hello"
- [x] `.vscode/launch.json` pro F5

**Hotovo, když:** F5 otevře Extension Development Host a příkaz otevře tab s textem, a to ve VS Code i v Cursoru.

## Fáze 2: Parser transkriptů (nejdůležitější a nejkřehčí část)

- [x] Uložit 3 až 4 anonymizované vzorové jsonl do `test/fixtures/` (assistant s usage, tool_use, thinking, subagent, poškozený poslední řádek)
- [x] `src/parser.ts`: z řádku JSON vytvoří událost (`usage`, `tool`, `title`, `meta`), neznámé typy ignoruje, nikdy nevyhodí výjimku
- [x] Inkrementální čtení: drží byte offset, čte jen přírůstek, nedokončený poslední řádek nechá na příští čtení
- [x] Deduplikace usage podle `message.id` (ověřit na fixtures, jestli se duplikuje)
- [x] Testy (`node:test`): usage součty, neúplný řádek, neznámý typ, deduplikace, extrakce `file_path` z `tool_use`
- [x] Rozhodnout z reálných dat a zapsat do DOKUMENTACE: jak poznat dokončený tah, formát souborů subagentů

**Hotovo, když:** `npm test` je zelený a součet tokenů z parseru sedí s ručním součtem na jedné reálné session.

## Fáze 3: Watcher a Store

- [x] `src/watcher.ts`: rekurzivní sledování `~/.claude/projects` (`fs.watch` + polling každých ~2 s jako záloha), ignoruje staré soubory (starší než 24 h se při startu nezpracovávají)
- [x] Počáteční načtení: u nedávných souborů přečíst celý soubor (tokeny od začátku session), u ostatních přeskočit
- [x] `src/store.ts`: `Agent { id, sessionId, parentId?, project, cwd, branch, title, model, tokens, currentTool, currentFile, startedAt, lastActivityAt, state, contextTokens }` (`cost` až ve fázi 4)
- [x] Odvození stavu podle sekce 5 v DOKUMENTACI (běží, idle, hotovo, zmizí po 5 min), časovač pro přechody
- [x] Subagenti se vážou na rodiče podle adresáře `subagents/`
- [x] Názvy "Agent 1, 2, ..." stabilní po dobu života agenta
- [x] Výpis stavu do Output channelu pro ladění (ve fázi 5 nahrazeno výpisem v tabu)

**Hotovo, když:** při spuštění Claude Code session se v Output channelu objeví agent s rostoucími tokeny a stav se přepne na idle a po 5 minutách zmizí.

## Fáze 4: Pricing, kontext a limit

- [x] `src/pricing.ts`: tabulka cen podle modelu, fallback pro neznámý model (označit cenu jako odhad)
- [x] Výpočet ceny z usage (input, output, cache read, cache write 5m / 1h)
- [x] Context window: poslední assistant zpráva, maximum modelu z konfigurace
- [x] `src/limits.ts`: součet tokenů za posledních 5 h, nastavení `agentExtension.limitBudgetTokens` (výchozí odhad pro Pro)
- [x] Statistiky: tokeny a cena dnes a za 7 dní, podle projektu (z jsonl `timestamp`)
- [x] Testy pricingu a okna 5 h

**Hotovo, když:** cena jedné reálné session je řádově v souladu s tím, co ukazuje `/cost` nebo `ccusage` (pokud ho máš), a odhad limitu reaguje na novou aktivitu.

## Fáze 5: Komunikace host a webview

- [x] Typy zpráv sdílené mezi `src/` a `webview/` (jeden soubor `types.ts`)
- [x] Host posílá snapshot celého stavu po změně (throttle ~250 ms) a při otevření panelu
- [x] Webview při načtení pošle `ready`
- [x] Webview dostává jen agregace a názvy souborů, ne texty zpráv
- [x] Zatím jednoduchý textový výpis agentů ve webview

**Hotovo, když:** v tabu se živě mění seznam agentů, tokeny a čas.

## Fáze 6: Scéna (canvas, sprity z kódu)

- [x] Canvas s `image-rendering: pixelated`, pevné logické rozlišení (např. 320×180) škálované na šířku panelu, `ResizeObserver`
- [x] Barvy z CSS proměnných VS Code (`--vscode-*`), čtení při změně tématu
- [x] `webview/sprites.ts`: pixelové matice hrdiny (2 až 3 varianty barev), monstra, ohně; jednoduchý renderer palety
- [x] Animace: idle (u ohně), chůze mezi táborem a bojištěm, útok, zásah monstra, přemýšlení, píše, čte, spí
- [x] Layout: bojiště vpravo s monstrem, tábor vlevo s ohněm; hrdinové se rozmístí podle počtu, subagenti menší u rodiče
- [x] Číslo s tokeny vyletí při každé nové assistant zprávě (z delty tokenů)
- [x] Vynucení limitu animací: `requestAnimationFrame` jen když je panel viditelný (jinak stop)
- [x] Monstrum: HP bar (zatím dekorativní, později vazba na limit), respawn po "porážce" (např. po N tazích)

**Hotovo, když:** s dvěma souběžnými Claude Code sessions vidíš dva hrdiny, kteří vyrazí do boje, a po skončení se vrátí do tábora.

## Fáze 7: UI nad scénou

- [x] Souhrn nahoře: počet běžících agentů, celkové tokeny, odhad limitu (procenta a bar)
- [x] Karta agenta: název, projekt, aktuální soubor / činnost, tokeny, cena, doba běhu, context bar
- [x] Damage přehled: tokeny každého agenta za aktuální souboj (zpráva o boji se resetuje po porážce monstra nebo po 5 minutách bez aktivity)
- [x] Sekce statistik (dnes, 7 dní, podle projektu)
- [x] Prázdný stav: "Žádní agenti nebězí" s hrdiny spícími v táboře

**Hotovo, když:** všechny údaje z požadavků (projekt, soubor, tokeny, cena, doba, kontext, počet agentů, limit) jsou vidět a sedí s daty ve Store.

## Fáze 7b: Vylepšení scény a UI

- [x] HP bar nad každým hrdinou: plný při práci, v idle se za 5 minut vyprázdní a hrdina zmizí; stejný bar s časem v kartě
- [x] Scéna: předkreslené pozadí (obloha, hory, les, tráva, cesta, stan, kosti), stíny, záře ohně, částice zásahů a porážky
- [x] Nová monstra (Ogre, Slime) s mrkáním, odskokem při zásahu, jménem a levelem
- [x] UI: dlaždice souhrnu, dvousloupcové rozložení, nové karty, žebříček souboje, tabulka statistik s podílem

## Fáze 7c: Rozložení podle návrhu A (v tabu editoru)

- [x] Tab v editoru zůstává a využívá celou šířku; použitelný i v úzké skupině editoru
- [x] Scéna 120 pixelů vysoká, velikost pixelu roste se šířkou tabu (max. 65 % výšky tabu), ostré pixely
- [x] Hezčí scéna: dithering oblohy, sníh na horách, osvětlené svahy, procedurální smrky, světlušky, pixelové písmo čísel
- [x] Povolání hrdinů (rytíř, mág, lukostřelec), subagent jako panoš v barvě rodiče
- [x] UI pod scénou: 4 dlaždice (vč. 5h limitu s barem), mřížka karet s portréty, vpravo damage meter jako skládaný bar a 7 dní podle projektu

## Fáze 7d: Interaktivita, pozornost, statistiky

- [x] Klik na hrdinu / kartu: výběr, detail (model, tokeny, posledních 5 nástrojů), šipka ve scéně, tooltip
- [x] Subagenti ve formaci kolem rodiče s tečkovaným spojením a počtem na kartě rodiče
- [x] Stav "čeká na tebe" a "chyba": červeně pulzující hrdina, karta a dlaždice
- [x] Varování před 5h limitem (dlaždice pulzuje od 90 %)
- [x] Jména podle projektu ("agent extension 1"), barva podle hashe projektu, název session pod jménem
- [x] Automatické otevření při startu vpravo, 1/4 šířky, zamčená skupina (`agentExtension.openOnStartup`)
- [x] Tlačítko ✕ na kartě skryje agenta ze scény; HP bar nebliká; klidnější oheň
- [x] Testy parseru (tool_result, API chyba)

## Fáze 8: Ověření v reálném provozu

- [ ] Týden běžného používání, sleduj: falešně "běžící" agenti, zmeškané agenty, výkon (CPU při 10+ sessions)
- [ ] Doladit prahy stavů a zapsat je do DOKUMENTACE (sekce 5 a 10)
- [ ] Zkontrolovat chování při více oknech Cursoru / VS Code zároveň
- [ ] Zkontrolovat chování při přepnutí tématu světlé / tmavé
- [ ] Ověřit na Cursoru i VS Code
- [ ] Kalibrovat rozpočet limitu Pro podle skutečných omezení, která potkáš

**Hotovo, když:** žádný z bodů nepůsobí rušivě po celý týden.

## Fáze 9: Zabalení (pro sebe)

- [ ] README: co to je, screenshot, instalace z `.vsix`, nastavení
- [ ] Ikona rozšíření
- [ ] `npx vsce package`, nainstalovat `.vsix` do Cursoru a VS Code, ověřit, že běží bez F5
- [ ] Aktualizovat DOKUMENTACI (struktura, příkazy) a sekci příkazů v CLAUDE.md

**Hotovo, když:** rozšíření běží z nainstalovaného `.vsix` v obou editorech.

## Později (mimo MVP)

- Monstrum jako limit (HP = zbývající limit)
- Dungeon s místnostmi podle projektů
- Levely hrdinů a trvalé XP
- Replay session
- Sprity generované AI
- Třídy hrdinů podle nástroje
- Status bar
- Hooks jako přesnější zdroj stavu
- Přesnější limit přes neoficiální endpoint (volitelně)
- Publikace: VS Code Marketplace (vsce, publisher, PAT) a Open VSX (ovsx) pro Cursor
