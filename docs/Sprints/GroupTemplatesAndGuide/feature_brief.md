# 1. Feature Definition and Core Value

Oggi un campo `file` di BeechCMS salva un URL nudo. Il significato dell'immagine (testo alternativo, didascalia, crediti, blocco SEO) non può essere legato all'immagine in modo strutturato e obbligabile dal server. L'unica struttura composta disponibile, il `repeater`, ha tre limiti che la rendono inadatta: non ammette sotto-campi `file`; non ammette sotto-campi localizzati, quindi un alt text multilingua è impossibile; e anche quando serve un oggetto singolo (`maxItems` pari a 1) restituisce un array di un elemento, così il consumatore dell'API legge `cover[0].image` invece di `cover.image`. Quest'ultima forma, se adottata da modelli e guide, diventa contratto pubblico e non si corregge più senza rompere i client.

Il problema reale è l'accessibilità e la qualità dei contenuti: immagini pubblicate senza alt, oppure con un alt in una sola lingua su un sito multilingua. Il mercato non ha una risposta da copiare (Payload, ACF e Sanity separano l'oggetto singolo dalla lista; Strapi lo fa con un flag sul componente, non confermato sulla versione attuale; nessuno obbliga l'alt a livello server per default). La feature rende BeechCMS capace di farlo con i pezzi che ha già, senza reinventare la libreria media e senza cambiare come le immagini vengono servite.

Tre interventi sul modello dei seed, più la loro documentazione:
1. un tipo di campo `group`, distinto dal `repeater`: un oggetto singolo con chiavi con nome;
2. il tipo `file` ammesso nei sotto-campi di `group` e di `repeater`;
3. i campi di testo localizzabili anche come sotto-campi di `group` e di `repeater`, riusando il sistema di localizzazione esistente.

Valore: chi gestisce il sito definisce da Dashboard, senza deploy, una immagine con alt obbligatorio e tradotto; chi consuma l'API riceve un oggetto pronto, già nella lingua richiesta. Modelli di seed e una guida spiegano le buone pratiche, così l'uso corretto è il percorso più facile.

# 2. Domain Boundaries and Business Rules

**Entità logiche coinvolte**
- **Branch di tipo `group`** (nuovo): un oggetto singolo, i cui sotto-campi sono definiti dallo schema. Valore: oggetto con chiavi con nome, mai un array.
- **Branch di tipo `repeater`** (esistente): una lista di oggetti con lo stesso sotto-schema. Resta una lista in ogni caso.
- **Sotto-campo**: foglia di un `group` o di un `repeater`. Tipi ammessi: quelli oggi consentiti nel repeater più `file`. Restano vietati `relation`, `repeater` e `group` annidati.
- **Sotto-campo `file`**: valore URL, della libreria media o esterno (gli URL esterni restano legali, come oggi).
- **Libreria media e registro dei file**: invariati. I file entrano sempre da presign e conferma, restano in R2, sono serviti da `/api/media/:key` (o dal dominio CDN opzionale), con chiavi immutabili.
- **Configurazione delle lingue e valore localizzato**: il sistema esistente di Field-Level Localization (lingue di progetto, dizionario per lingua, risoluzione per richiesta).
- **Modelli di seed del seed builder e guida alla modellazione**: contenuti di prodotto, non entità di dominio, ma parte del risultato.

**Regole ferree**
1. **Nessuna migrazione, nessuna modifica ai seed esistenti.** Un `repeater` con `maxItems` pari a 1 mantiene la sua forma (array). Non esiste conversione automatica verso `group`.
2. **Il `group` non introduce una nuova forma fisica di colonna.** Si salva come il repeater: un documento JSON in una colonna `TEXT`. Aggiungere o togliere sotto-campi non genera DDL e non riscrive righe.
3. **Il vocabolario dei sotto-campi resta chiuso a foglie più `file`.** Nessun annidamento di `group`, `repeater` o `relation`.
4. **L'obbligatorietà di un sotto-campo è imposta lato server per ogni client** (dashboard, API, SDK, MCP), non solo nell'interfaccia. Vale solo quando il gruppo (o la riga del repeater) è presente; se il gruppo stesso è obbligatorio, i suoi sotto-campi obbligatori lo sono.
5. **Localizzazione dei sotto-campi: opt-in per sotto-campo**, solo sui tipi testuali già localizzabili (`text`, `richtext`, `json`), come oggi per i campi di primo livello. Il valore è lo stesso dizionario per lingua. Attivarla o disattivarla è un'operazione di solo metadato: nessuna DDL, nessun backfill, i valori scritti prima restano leggibili.
6. **Un `group` o `repeater` che contiene sotto-campi localizzati deve avere storage `plain`.** La classificazione dei dati vale per l'intera colonna: un gruppo con classificazione che cifra o calcola un digest renderebbe illeggibile il dizionario. La combinazione va rifiutata esplicitamente in validazione, non ignorata.
7. **Risoluzione della lingua identica ai campi di primo livello.** Il parametro `?lang`, l'header `Accept-Language` o il default di progetto producono un payload piatto: dentro `group` e `repeater` ogni sotto-campo localizzato arriva come stringa nella lingua richiesta, con lo stesso comportamento di ripiego sulla lingua predefinita.
8. **Rimuovere una lingua dalla configurazione non cancella mai le traduzioni scritte.** Valgono i principi esistenti: nessuna perdita di dati, aggiunta soltanto.
9. **Rilevamento d'uso e pulizia dei file orfani devono trattare il `group` come portatore di media**, come già fanno per `file`, rich text, JSON e `repeater`. Un file referenziato da un sotto-campo `file` risulta "usato"; la cancellazione protetta e la pulizia del cestino lo rispettano.
10. **Nessun filtro, ordinamento o ricerca per sotto-campo.** Su `group` e `repeater` resta possibile soltanto il controllo vuoto / non vuoto sull'intero campo. La classificazione dei dati vale per l'intero campo, non per i sotto-campi.
11. **Trasferimento CSV:** un seed con `group` non è "piatto". Il CSV non è disponibile per quel seed e resta disponibile l'NDJSON.
12. **Il campo `file` semplice resta valido e invariato** per i casi senza metadati, per esempio una foto profilo di una persona.

**Perimetro dei modelli di seed**
- `article.cover` passa a un `group` immagine con alt.
- `person.photo`, `event.contact_*`, l'indirizzo di `person` restano campi piatti: sono dati che si ordinano, si filtrano o hanno classificazioni diverse.
- Nuovo modello "immagine" e esempi di `seo` e `cta`.

# 3. Primary Requirements (User Stories)

* AS A progettista di un seed (proprietario del sito non tecnico) I WANT definire dal seed builder un gruppo `image` con file, testo alternativo, didascalia e crediti SO THAT l'immagine e il suo significato viaggiano insieme come un unico oggetto.

* AS A redattore I WANT compilare l'alt text accanto all'immagine nello stesso blocco, obbligatorio quando lo schema lo richiede SO THAT non pubblico immagini senza testo alternativo.

* AS A redattore di un sito multilingua I WANT scrivere l'alt text in ogni lingua con il selettore di lingua dell'editor SO THAT ogni visitatore riceve l'alt corretto per la sua lingua.

* AS A sviluppatore frontend I WANT ricevere il gruppo come oggetto con chiavi con nome, non come array di un elemento SO THAT leggo `cover.image` e `cover.alt` senza indici.

* AS A sviluppatore frontend I WANT che l'alt text arrivi già nella lingua richiesta con `?lang` SO THAT il payload è pronto al rendering senza risolvere dizionari lato client.

* AS A progettista di un seed I WANT inserire campi `file` dentro un repeater SO THAT posso modellare gallerie con un alt per immagine e immagini diverse per lingua.

* AS A proprietario del sito I WANT partire da modelli già pronti (immagine, SEO, pulsante, articolo con copertina) SO THAT applico le buone pratiche di accessibilità e SEO senza progettarle da zero.

* AS A nuovo utente di BeechCMS I WANT una guida che spieghi quando usare un campo `file`, un `group` o un `repeater`, i loro limiti e come ottenere un alt multilingua SO THAT scelgo la struttura corretta al primo tentativo.

* AS A proprietario di un sito esistente I WANT che i miei seed attuali, compresi i repeater, continuino a funzionare senza modifiche SO THAT non devo migrare dati né correggere i client.

* AS A redattore I WANT che la libreria media mostri "usato da" e blocchi la cancellazione anche per i file dentro gruppi e repeater SO THAT non rompo contenuti che usano quelle immagini.

# 4. Secondary Requirements and Logical Constraints

**Casi limite sulla forma dei dati**
- Gruppo assente e gruppo vuoto vanno distinti: l'architetto deve decidere e documentare come si serializza un gruppo non valorizzato (per esempio assente come nullo) e come lo legge l'API.
- L'obbligatorietà dei sotto-campi non si applica a un gruppo facoltativo non presente.
- Sotto-campo `file` con URL non valido: errore di validazione per quel sotto-campo, non per l'intero entry.
- I limiti di dimensione del file e il tipo accettato (`accept`, `maxSize`) valgono anche per i sotto-campi `file`, con le stesse regole dei campi di primo livello, comprese le limitazioni già note (la dimensione dichiarata dal client, non verificata sui byte).
- Unicità e formato degli alias dei sotto-campi dentro il gruppo; parole riservate; identificativi nel formato esistente.
- Un sotto-campo localizzato con un valore scritto prima dell'attivazione (stringa semplice) resta leggibile.

**Localizzazione dei sotto-campi**
- L'obbligatorietà di un sotto-campo localizzato vale per la lingua predefinita, come per i campi di primo livello. Va evitata la regressione già nota sull'obbligatorietà in aggiornamento (correzioni PR 439 e 441 del filone Field-Level Localization).
- Lingua richiesta senza traduzione: ripiego sulla lingua predefinita, come oggi.
- Chiavi di lingua orfane nel dizionario restano finché non c'è uno strumento di pulizia (fuori ambito, come in v1 della localizzazione).
- La ricerca full-text sui contenuti di un `group` o `repeater` non è stata verificata: l'architetto deve controllare se oggi indicizza il contenuto dei sotto-campi e, se non lo fa, documentarlo come limite.

**Superfici che elencano i tipi di campo** (tutte devono conoscere `group`, la possibilità di `file` e di `localized` nei sotto-campi): validazione dei seed, impronta dello schema e introspezione, generatore di tipi, tipi dell'SDK client e dell'SDK degli script, strumenti MCP e CLI per lo schema, schemi duplicati del dashboard, registro dei campi del dashboard, seed builder, documentazione di riferimento e docs generate.

**Esperienza di editor e dashboard**
- Il `group` si mostra come un blocco etichettato che riunisce i suoi sotto-campi; un `repeater` con un solo elemento resta comodo da compilare da vuoto.
- Il selettore di lingua dell'header dell'Entry Editor si applica anche ai sotto-campi localizzati, con le stesse indicazioni di "non ancora tradotto" dei campi di primo livello.
- La vista tabella mostra un riepilogo leggibile di un gruppo (per esempio il nome del file o la miniatura più l'alt), non JSON grezzo.
- I modelli di seed devono poter contenere un gruppo con sotto-campi: oggi il definire un modello descrive solo campi piatti.
- Gli entry template (modelli di compilazione di un entry) devono poter memorizzare, validare e precompilare valori con gruppi, e le loro immagini devono contare nel rilevamento d'uso.

**Integrazioni**
- Le automazioni con azione di modifica campo, applicate a un campo `group` o `repeater` che contiene sotto-campi localizzati, devono comportarsi come oggi con i campi localizzati: rifiuto esplicito, finché le automazioni non sanno unire le lingue.
- L'esportazione e l'importazione NDJSON devono trasportare i gruppi senza perdita.

**Vincoli di consegna**
- Il perimetro è ampio. Lo stage di pianificazione deve valutare la divisione in più sprint, con una linea naturale: (a) `group` e `file` nei sotto-campi; (b) localizzazione dei sotto-campi; (c) modelli e guida.
- Obiettivo di usabilità verificabile: tre gruppi costruibili da zero senza trucchi, dal seed builder al consumatore API: `image` (file, alt, didascalia, crediti), `seo` (titolo, descrizione, immagine social) e `cta` (etichetta, URL). Diventano i modelli e gli esempi forniti con BeechCMS.

**Tensioni dichiarate e non risolte qui**
- Un'immagine puramente decorativa non ha un alt significativo, ma un alt obbligatorio impedisce di lasciarlo vuoto: nel modello "immagine" l'alt è obbligatorio, e per le decorative si usa un campo `file` semplice o un alt facoltativo. Un indicatore "decorativa" è fuori ambito.
- Limiti noti ereditati dal repeater e documentati nella guida: niente filtro o ordinamento per sotto-campo, classificazione dei dati per l'intero gruppo, CSV non disponibile.

# 5. Out of Scope (Discarded during sparring)

**Metadati sull'asset della libreria**
- Alt text, tag, descrizione, EXIF, copyright o hotspot sulla riga del file nella libreria media. L'alt dipende dal contesto d'uso e vive nel seed.
- Segnalazione "immagini in uso senza alt" nella libreria.
- Generazione automatica di alt o didascalie con AI.
- Modifica delle immagini (ritaglio, punto focale).

**Importazione e servizio dei file**
- Importazione da URL esterno (scaricare e salvare in R2): scartata per rischio (richieste verso host arbitrari, tempi del Worker, memoria) senza beneficio sufficiente. Gli URL esterni restano accettati come oggi.
- Qualsiasi cambio nel modo di servire le immagini, incluse la cache degli originali e `MEDIA_CDN_URL`.

**Permessi**
- RBAC applicato alle immagini, attributo "seed d'origine" sul file, permessi per cartella. Da riaprire solo con uno scenario concreto (per esempio più clienti nella stessa istanza che non devono vedere i file degli altri).

**Automazioni sui media (sprint a parte, con motore delle automazioni migliorato)**
- Azione "sposta nella cartella" con percorso composto da template (per esempio `Prodotti/{{categoria}}`) con creazione automatica delle cartelle e avviso non bloccante nell'editor; errore subito all'editing se il percorso supera la profondità massima.
- Azione "rinomina il nome visualizzato" da template.
- Stato dell'automazione e contesto prima/dopo, per far seguire il file al cambio di valore: oggi il runner non conserva alcun valore precedente.
- Regole già fissate da portare nello sprint: pulizia dei segmenti (la barra nel valore sostituita, spazi tolti, troncatura a 80 caratteri); segnaposto vuoto uguale a nessuno spostamento con voce nel registro; riuso della cartella esistente anche in esecuzioni parallele; spostamento solo dei file ancora nella radice; rinomina solo dei file mai rinominati; azione limitata ai file citati nei campi dell'entry che ha fatto scattare l'automazione, mai cancellazione; creazione dell'automazione riservata a chi ha `media:organize` globale; cartella eliminata uguale a fallimento visibile.
- Verbo "dichiarare il file usato": scartato, l'uso è calcolato dalla scansione degli entry e non si dichiara.
- Altri verbi sui media finché non esiste un caso reale.

**Forma e conversione dei dati**
- Srotolare il repeater con `maxItems` pari a 1 in oggetto; convertitore automatico dei seed esistenti verso `group`.
- Appiattire un gruppo in colonne CSV (`cover.image`, `cover.alt`).
- Annidamento di `group`, `repeater` o `relation` dentro un gruppo; `relation` nei sotto-campi.
- Filtro, ordinamento e classificazione per sotto-campo.
- Spostare `person.photo`, `event.contact_*` o l'indirizzo di `person` in gruppi.

**Altro**
- Modifiche all'interfaccia della libreria media, già consegnate nel filone precedente.
- Strumento di pulizia delle chiavi di lingua orfane.
