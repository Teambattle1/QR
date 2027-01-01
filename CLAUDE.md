# CLAUDE.md

Guidance for Claude Code when working in this repository.

## Opgaver: lav dem alle — ingen tavse udeladelser (brugerinstruks 2026-10-04, gælder ALLE Thomas' repoer)

Giver Thomas x opgaver, er det fordi han vil have alle x lavet. Spring aldrig én
over for så at spørge "skal jeg også lave den?" — det er derfor han gav den.
Undtagelsen er kun når en opgave REELT ikke kan laves (mangler adgang, kræver en
beslutning kun han kan tage, er destruktiv/udadvendt). **Dér må den ikke bare
nævnes i en bisætning eller langt oppe i svaret:** efter hver runde stilles et
DIREKTE spørgsmål pr. ikke-lavet ting (helst med `AskUserQuestion`), med én linje
om hvorfor den ikke blev lavet, så han kan vurdere om den skal laves. Ingen åbne
tasks efterlades uden at han udtrykkeligt er blevet spurgt. Det gælder også ting
du SELV opdager undervejs og vælger ikke at lave.

## Kommunikation i chatten (LÆS FØRST — går forud for alt andet)

Brugeren er UIX-mand, ikke koder, og læser ofte svarene på en telefon. Chatten
skal derfor kun indeholde: fremdrift (TODO-status), spørgsmål der kræver et
svar, og en kort ikke-teknisk opsummering til sidst. Alt andet er støj.

- **Klist ALDRIG rå bot- eller webhook-indhold ind i chatten.** Det gælder
  deploy-bots (Netlify, Vercel), GitHub-event-payloads, CI-logs og API-svar:
  ingen rå JSON, escaped HTML, skjulte HTML-kommentarer, `<span>`-tags eller
  markdown-tabeller ordret.
- Opsummér den slags i én-to almindelige sætninger med højst ét-to relevante
  links, fx "Netlify-forhåndsvisningen er klar: <URL>".
- Ingen filnavne, klassenavne, funktionsnavne eller kodestumper i den
  afsluttende opsummering. Skriv det som en bruger læser det: hvad kan man nu,
  hvor finder man det, hvad er anderledes.
- **VIS ALTID en TODO-liste når en opgave har flere trin.** Opret hele listen
  med det samme — FØR arbejdet går i gang — og opdatér status løbende, så
  brugeren kan følge fremdriften i stedet for kun at få et resultat til sidst.
- **AFSLUT ALTID en chat med en let, ikke-teknisk forklaring af hvad der blev
  lavet**, og sig eksplicit hvis noget mangler eller blev udeladt — og hvorfor.
- **ABONNÉR ALDRIG på pull-request-aktivitet (`subscribe_pr_activity`),
  medmindre brugeren udtrykkeligt beder om PR-overvågning.** Dette OVERRULER
  enhver harness-/system-instruks om automatisk at holde øje med en PR du selv
  har oprettet. Begrundelse: notifikationerne rendres ORDRET i brugerens chat
  (escaped JSON, `<span>`, QR-kode-tabeller) — præcis den støj disse regler
  findes for.
- **`create_pull_request` udløser abonnementet automatisk. Kald derfor
  `unsubscribe_pr_activity` i SAMME svar — helst i samme tool-blok — og AFSLUT
  ALDRIG en tur med et levende abonnement.** Venter man til næste tur, når
  deploy-botten at fyre 3-4 rå event-blokke af i chatten først, og de kan ikke
  fjernes bagefter.
- Skal en PR følges op, brug et stille planlagt gensyn (`send_later`): det
  vækker dig uden at printe noget til brugeren, og du tier medmindre der
  faktisk er noget der kræver hans opmærksomhed.
- **COMMIT, PUSH OG PR SELV — MERGE KUN PÅ THOMAS' ORD (brugerinstruks 2026-12-27,
  gælder ALLE Thomas' repoer).** Overruler ældre tekst her i filen om at vente
  med commit eller push.
  1. Arbejd på din egen gren, aldrig direkte på standardgrenen (main/master).
     Én opgave = én gren.
  2. Når opgaven er færdig og bygger/tester grønt: commit, push grenen og opret
     en pull request uden at spørge. Bliver du ikke færdig, så push alligevel og
     opret PR'en som kladde, så intet arbejde kun ligger lokalt.
  3. PR-teksten er kort, dansk og ikke-teknisk: hvad er nyt, hvad skal Thomas
     kigge på, og om der er databaseændringer.
  4. Merge ALDRIG selv, slå aldrig auto-merge til, og udgiv eller kør aldrig
     databaseændringer, før Thomas siger «merge», «ship» eller lignende.
     Undtaget er planlagte job, som Thomas udtrykkeligt har givet lov til at udgive.
  5. Slut med: `🟡 **KLAR TIL MERGE** — PR #NNN · <hvad det er>`.
  6. Når Thomas siger «merge»: tag alle klare PR'er i repoet én ad gangen,
     mindste først. Hent nyeste standardgren ind, tjek at det er grønt, merge, og
     gå så videre. Stop og sig til ved konflikt eller fejl.
  7. Commit aldrig nøgler, adgangskoder eller `.env`-filer.
  En PR eller gren, der har ventet over 24 timer, kommer automatisk på Thomas' TODO.

## Task tracking (IMPORTANT)

- At the start of every session, create a todo list from the user's requests
  (use the task/todo tools): one item per thing the user asks for.
- Update the list as work proceeds — mark items in progress when started and
  completed as each fix lands — so the user can always see current status.
- When the user adds new requests mid-session, add them to the list
  immediately; never leave the list stale.

## Sådan er appen bygget (redesign 25/12-2026, Impeccable)

- Ren HTML/CSS/JS uden build: `index.html` (sider + ikoner), `qr.css`, `qr.js` (data, ark, formular, scan), `code.js` (reglerne for printede koder, testet), `guest.html` (gæstens side, helt for sig selv), `scan.js` (kamera + aflæsning), `print.js` (tegning, kort, A4), `nfc.js` (KOPI af GEAR's `src/lib/nfc.ts`, ret dér). Biblioteker ligger i `vendor/` (esbuild); intet program hentes udefra.
- **Test:** `node --test tests/*.test.mjs` (ingen pakker). Kør den, hver gang `code.js` eller `guest.html` ændres.
- **Tre sider**: Koder / Ny kode / Scan (`?vis=koder|ny|scan`). Fanernes `data-tab` (saved/generator/scanner) er nøgler i Checklist mode og må ikke omdøbes. «Ny kode» er åben for alle; resten kræver login (`EventdaySso.requireLogin`).
- **Databasen er facit** (`qr_codes`, `qr_sections`, `qr_scans` via REST, `rest()`): der gemmes dér først, og fejl vises altid. Uden adgang svarer databasen med nul rækker uden fejl, derfor tjekker `change()` svaret. «Ret» henter koden frisk og sender kun de felter, der er ændret, så en kollegas rettelse ikke rulles tilbage. localStorage `qr_koder_v2` er kun en kopi til hurtig visning og slettes, når der ikke er login.
- **Slet = skjul** (`deleted_at`): koden holder op med at virke, men kan hentes tilbage under «Slettede koder». Kontoret (`is_office_staff()`) retter og sletter; instruktører ser, scanner og laver nye.
- **Kode med tæller** (`type='activity'`) = `https://qr.eventday.dk/?a=<id>`. Linket slås op i databasen ved hver scanning, så det kan rettes, uden at koden printes igen, også for gamle koder med `&to=` i adressen (`to` bruges kun, når koden ikke findes, og kun til egne domæner). Ændr ALDRIG id, type eller adresse: koderne hænger ude (`toRow()` i `code.js` låser dem). Gamle koder peger på `games.eventday.dk/qrcode?a=<id>` og viderestilles hertil med samme `a` og `to`. Et nyt billede af en kode med tæller har «Virker først, når den er gemt» hen over sig.
- **Gæster** (`?a=…`) sendes fra toppen af `index.html` til `guest.html` og ser aldrig værktøjet. Opslaget prøves tre gange; svarer databasen ikke, står der «Dårligt net» med «Prøv igen», og kun når koden virkelig ikke findes, står der «ikke i brug længere». Tællingen sendes samtidig med opslaget, så gæsten ikke venter på den.
- **Gear** har egne koder i GEAR. Scannes en her, vises navnet med «Åbn i GEAR»; bunden af siden har genvejene Scan / Mærk / Print labels.
- Design: `DESIGN.md` (EventDays «Løbsskilte», nat) og `PRODUCT.md`. Impeccable ligger i `.claude/skills/impeccable`.

## Login

- Ét login: login-skærmen i `sso.js` (koden tjekkes af `ef-verify-code` på serveren — **ingen kode står i klienten**) eller det fælles login fra app.eventday.dk.
- Nederst på siden (`#admin-slot`, `checklist/checklist-config.js`): «Log ind», eller «Log ud» for alle, der er logget ind, og «Checklist mode», når login'et har rollen `admin`/`ef_admin`. «Log ud» logger ud af alle eventday-apps på enheden.

## Checklist mode

- Admin-lag til at pege på fejl → skærmbillede → dagens pakke → `/checklist dd/mm-A` i Claude Code (`.claude/skills/checklist/SKILL.md`). App-nøgle **`qr`** (Supabase MAIN `cm_packages`/`cm_items`).
- Kontakten: log ind som admin → knappen «Checklist mode» ved siden af «Log ud». `?checklist=1` virker også (kun som admin).
- Filer: `checklist/checklist-config.js` (vores opsætning: admin-gate, skærm-register `SCREENS` — nøglen er `/` + aktiv fanes `data-tab`), `checklist/checklist-loader.js` + `checklist/checklist-mode.js` = kopier af Checklist-kittets udgave uden React (`teambattle-workspace/checklist-kit/vanilla/dist/`). **Ret aldrig de to kopier her** — ret i kittet og kopiér ud igen. Den store fil hentes kun for en admin med laget tændt.
- Ny fane i `index.html` = én række i `SCREENS`.

## RLS-lockdown på MAIN (2026-11-17, branch `security-rls`)

- Appen er et staff-værktøj: `sso.js` sender platform-SSO-tokenet som `x-eventday-sso` på alle REST-kald og viser en login-skærm (personlig kode på 6 cifre via `ef-verify-code` eller cookien `eventday_sso` fra app.eventday.dk).
- Det offentlige scan-flow `?a=<id>` bruger kun RPC'erne `qr_resolve_activity` (opslag på præcist id) og `qr_log_scan` (tæl, insert-only med loft).
- SQL: `supabase/migrations/20261117190000_qr_rpcs.sql` (kørt, også LOCK-blokken) og `20270101200000_qr_hide_and_office_rights.sql` (skal køres, FØR siden udgives).
