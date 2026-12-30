# paseo-drop-path

Plugin Paseo (app desktop e Paseo nel browser). Quando si trascinano file o cartelle dal Mac sul campo messaggio di una chat, invece del caricamento sul daemon inserisce nel messaggio il percorso locale (tra virgolette se contiene spazi).

## Come funziona
- `client/web.ts` registra un listener `drop` sulla finestra in fase di cattura (unico punto con globali DOM, protetto da `Platform.OS === "web"`).
- App desktop: il percorso reale arriva da `window.paseoDesktop.webUtils.getPathForFile` (esposto dal preload Electron di Paseo). Se fallisce, il plugin NON intercetta e Paseo carica il file come prima.
- Browser (anche PWA installata): il browser non rivela mai il percorso, solo nome, peso e data di modifica. Il client li manda con l'RPC `locate-dropped` e `server/locate.ts` ritrova il file sul disco (cartelle della home a un livello, due in Downloads, Desktop, Documents, Movies, Videos, Pictures e Music, cartella temporanea, poi Spotlight con `mdfind`), confrontando nome, peso e mtime (tolleranza 2 s). Se nessun daemon lo trova entro 6 s, il plugin rimanda a Paseo il drop originale e parte il caricamento normale (col suo limite di 50 MB).
- Il client del plugin gira una volta per ogni host collegato: ogni istanza registra il suo daemon in `window.__paseoDropPathLocators` e il drop li interroga tutti, vince il primo che trova i file.
- Il campo si trova dal DOM risalendo dal bersaglio del drop, dentro `[data-testid="message-input-root"]`. Da Paseo 0.23 è un editor ProseMirror (`contenteditable`), a cui il percorso si passa con un evento `paste` costruito dal plugin; se l'editor non lo annulla (campo bloccato) parte il caricamento normale. La vecchia `textarea` resta gestita per i Paseo precedenti.
- Dopo l'inserimento il plugin rimanda a Paseo un `drop` vuoto sullo stesso bersaglio: serve ad azzerare l'overlay "rilascia qui" senza caricare nulla (il listener ignora gli eventi non fidati, `isTrusted` falso).
- Stessa cosa quando il file si incolla nel campo (`paste`) o si sceglie dal pulsante «allega» (`change` sull'input nascosto di Paseo, solo se l'ultimo clic era sulle voci file o immagine del menu). Tutte le strade passano da `takeOver`, che alla fine restituisce l'evento a Paseo, con i file se il percorso non si trova, vuoto se è stato inserito. Un'immagine copiata negli appunti (`image.png` creata sul momento) non è un file e si carica.
- Nell'app desktop il pulsante «allega» apre una finestra di sistema che il plugin non vede, quindi lì il file si carica ancora. Trascinare e incollare funzionano.
- Esclusi dall'intercettazione: terminale (gestisce già i percorsi) ed esplora file.

## Trappole
- Non esiste un'API ufficiale dei plugin per il drop o per la bozza del composer: il plugin dipende dal DOM dell'app. SINTOMO se si rompe dopo un aggiornamento di Paseo: il drop torna a caricare il file, oppure il testo non compare nel campo. Controllare che `message-input-root` esista ancora nel bundle (`app-dist/_expo/static/js/web/index-*.js`) e che il preload esponga ancora `paseoDesktop.webUtils`.
- SINTOMO, ogni file trascinato si carica e `paseo plugin logs` non dice niente (30 dicembre 2026): il plugin non trova il campo, perché Paseo aveva cambiato la `textarea` con un editor. Se succede di nuovo, guardare quale elemento c'è dentro `message-input-root`. Se invece nei log c'è «file non trovati», il campo va bene e manca il file.
- Per provarlo senza mouse: nella pagina si avvolge `window.addEventListener` per raccogliere il listener di `drop`, si ricarica il plugin e si chiama il listener con un evento finto (`isTrusted: true`, `File` con nome, peso e data del file vero). Aside rifiuta il drop di file via CDP.
- SINTOMO «too large (max 50MB)» trascinando nel browser: il file non è stato ritrovato da nessun daemon (o il plugin è fermo). Su desktop il percorso si legge diretto, nel browser serve la parte server.
- SINTOMO nel browser alcune immagini si caricano e altre danno il percorso (24 dicembre 2026): Spotlight non indicizza le foto di Photo Booth (`Pictures/Libreria Photo Booth/Pictures`) né lo screenshot trascinato dalla miniatura nell'angolo, che vive solo in `$TMPDIR/TemporaryItems/NSIRD_screencaptureui_*`. Ora si cercano entrambi. Per un caso nuovo `paseo plugin logs paseo-drop-path` elenca i file non trovati, e il file caricato sta in `~/.paseo/uploads`. Il percorso temporaneo dello screenshot non è eterno, macOS prima o poi lo cancella.
- Un file che non è su nessun computer collegato (foto dal telefono) si carica ancora, è voluto.
- Nel browser il `DataTransfer` va letto in modo sincrono dentro l'evento `drop` (file e `webkitGetAsEntry`): dopo il primo `await` è vuoto.
- Percorso valido solo sul computer dove sta il file: con chat su un host remoto (VPS) il file non esiste lì.
- Dopo modifiche al sorgente: `npm run typecheck` e `npm test`, poi `paseo plugin reload paseo-drop-path` (mai riavviare il daemon).
- Il drag da Finder non è automatizzabile da script; nel browser si può provare con un drop fidato via CDP (`Input.dispatchDragEvent` con `files`).

- TRAPPOLA, SINTOMO, le modifiche appena provate spariscono e gira la versione vecchia: sul Mac mini il giro di `paseo-setup` ogni 30 minuti mette in stash ciò che non è committato. Commit prima delle prove lunghe, altrimenti `git stash pop`.
- Il controllo quotidiano di `paseo-setup` (`prova_web.py`) prova dal vivo il pulsante «allega» a ogni nuova versione web di Paseo e apre da solo una chat se il percorso non compare più.

## Registro ufficiale dei plugin
- Scheda `themattvision/drop-path` su plugins.paseo.sh, pubblicata dal 12 novembre 2026. Il codice è pubblico, quindi niente nomi di cartelle o dati personali di Matteo.
- Gli aggiornamenti di un plugin Git NON sono automatici. Si alza `version`, si crea il tag, poi si apre una issue con il modulo «Submit a plugin» di `getpaseo/plugins` (etichetta `submission`, titolo «Update Drop path to vX.Y.Z», Source con il link al tag e il commit, sezione «Update existing listing»). Un bot apre la PR di revisione e il revisore blocca il commit approvato.
- Video e copertina della scheda sono `assets/demo.mp4` e `assets/cover.png`, dichiarati in `media` (la prima immagine è la miniatura). Per cambiarli si pubblica una versione nuova e si apre la solita issue di aggiornamento, senza usare `listing.media` nel registro (vincerebbe sul manifest e resterebbe vecchio).
- TRAPPOLA, SINTOMO: nella pagina del plugin il clic sul video lo scarica invece di aprirlo. Un percorso relativo diventa un link raw di GitHub, che serve gli mp4 come `application/octet-stream`. Il video va quindi dichiarato con l'indirizzo jsDelivr fissato a un commit già pubblicato (`https://cdn.jsdelivr.net/gh/themattvision/paseo-drop-path@<commit>/assets/demo.mp4`), che risponde `video/mp4`. Le immagini possono restare relative.
- Il video si rigenera dai sorgenti nella cartella degli agenti `drop-path-video` (`gen.py`, HyperFrames).
- La scheda usa `OVERVIEW.md` e `OVERVIEW.it.md`, senza comandi di installazione né toni promozionali, altrimenti il controllo la rifiuta.
