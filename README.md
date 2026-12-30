# Datasheet Assistant

Drop a chip datasheet. The app checks it, opens it next to a chat, and answers questions about it. Each answer is marked in the PDF, on the row or line it comes from. If the answer isn't in the document, it says so instead of guessing.

**[Try it online](https://datasheet-assistant-ten.vercel.app)** · [Release notes with pictures](RELEASE.md)

![The BME280 datasheet on the left with one line highlighted on page 32. On the right, the question about its I2C address and the answer 0x76.](docs/desktop.png)

## Why

Datasheets run to hundreds of pages, and engineers lose time searching them for one number. A general chatbot can invent that number. This one answers only from the document and shows the source, so you can check it.

## How it works

    Find      dropped PDF, link, or part number -> KiCad parts list or maker's website
    Check     is it readable, and does it look like a datasheet? -> continue, or ask the user
    Prepare   PDF -> text and tables by page -> passages -> embeddings -> PostgreSQL
    Answer    question -> keyword + meaning search -> 12 passages -> LLM -> checks -> answer with pages

- **Any chip.** 19,400 part numbers link to 7,800 datasheets. A PDF link or file works too. Addresses inside the local network are refused.
- **The PDF is checked first.** Rules look for what datasheets contain, such as maximum ratings, electrical characteristics and pin tables. In a test with 20 PDFs, all 12 datasheets were accepted, and all 8 other documents (papers, a tax form, a tutorial) were refused. The rules also know datasheets of finished products, such as sensors, cameras and meters: 8 of 8 that were not used for tuning were accepted, and 8 of 8 new other documents were refused. The check runs locally, so a refused PDF is never sent to Google. For a dropped PDF, only the passages that match a question are sent.
- **Answers are marked in the PDF.** PDF.js shows the document. The app compares the words of the cited row with the text on the page to find its place. It found all 48 passages behind 41 test answers.
- **Tables keep their structure.** Most datasheet answers are in tables. The reader (pdfplumber plus custom code) handles merged cells, headings of several rows, tables without lines or headings, tables that continue on the next page, and pages with two columns of text. Each row is stored as `Column: value`.
- **Two searches, combined.** BM25 in SQL finds pin names and register addresses. pgvector finds passages worded differently from the question. Reciprocal rank fusion merges them.
- **Follow-up questions cost nothing extra.** Rules, not a model, decide if a question such as "and at 85 °C?" leans on the one before it. Then both are searched and sent together. A question that stands alone is handled as if it were the first.
- **Private PDFs stay on the computer.** The server checks the mark before anything else, so neither the question nor any text of the PDF reaches the LLM. The reader gets the matching pages by keyword search.
- **The LLM is not trusted.** A cited source must be a passage it was really given, or the answer is dropped. A number that is not printed in the cited text, with the same digits and sign, is not shown. The reader gets the matching pages instead.
- **Minimum is not maximum.** The answer is compared with the columns of the cited table, so a minimum given as the maximum, or mA in place of µA, is noticed. Then the next model is asked. The short answer must also fit its own explanation: if its number is not in there, it is left out. If none does better, the answer is not shown and not saved. In a live test it once refused a right answer (±35 mA in a maximum column); that is fixed, and on about 400 saved answers it now gives no false alarm. Of made-up wrong answers it caught 101 of 117 with a value from the wrong column and 74 of 76 with a wrong unit.
- **A value keeps its place.** Headings over several rows become one name for each column, such as "FSR / ±2.048 V". Names printed sideways count, and a second heading inside a table starts a new part. Conditions for a whole table and the notes below it stay with the rows they belong to. The check then also refuses a value from the wrong column or row, such as the noise at another range. All rules look at the layout or at what the question names, and none knows a specific chip.
- **An unclear datasheet is reported as unclear.** Some tables print a value in the typical column, with a condition that calls it a maximum. The app gives both readings and does not choose. It also says so when the answer calls a value typical or maximum and the datasheet does not.
- **Each step is timed.** Every reply has the milliseconds for search, model and check, and the tokens of each request. The server log has one line for each question, without its text.
- **It keeps working at the free limit.** When a model is busy or at its limit it tries the next one. When a model is slow, it asks the next one as well after 2 seconds and uses the first good answer. If none answers, it falls back to showing the best passages.

- **Online, the browser reads the PDF.** The same Python reader runs in the visitor's browser with Pyodide, in several workers, so a dropped PDF is never uploaded and reading costs the server nothing. The passages are kept in IndexedDB and searched there with the same BM25 formula. The server gets only the question and the matching passages, and keeps neither. In a test with seven PDFs, Chrome gave exactly the same passages as the reader on a computer.
- **Early questions are answered early.** Reading 1,371 pages in the browser takes minutes. A quick text search finds the pages that fit the question, these are read first, and the answer says how many pages were read by then. "Not found" is only said after all pages.
- **The same question is free.** Good answers about a dropped PDF are kept in the browser with the PDF, and deleted with it.
- **Links work online too.** Browsers may not read files of other sites, so the server downloads the PDF and streams it to the browser. It refuses addresses inside a network, anything that is not a PDF, and requests from other sites. Nothing is stored.
- **It can have a backup.** With a key for Groq, an open model answers when every Gemini model is busy or used up. It gets the same rules and its answers the same checks. When a question is too long for the free plan, the last passages are left out, and then the site never says "Not found".
- **It waits its turn.** The free LLM tier allows a few questions a minute. When every model is at that limit, the server waits as long as Google says and asks again.

Built with Next.js, TypeScript, PDF.js, PostgreSQL with pgvector, Python and Gemini, with Groq as an optional backup.

## Results

Measured on 29 December 2026.

**Written answers**, 53 questions on the four built-in datasheets, answered by `gemini-3.1-flash-lite` on the free tier:

| | Score |
|---|---|
| Correct answers | 98% (42 of 43) |
| Correct pages | 95% (41 of 43) |
| Correct "Not found", when the datasheet has no answer | 100% (10 of 10) |

The second backup, `gemini-3.5-flash-lite`, got 39 of 43 right (91%), 40 of 43 pages and 10 of 10 "Not found". It is asked only when the models before it are slow, busy or at their limit.

The one wrong answer of the first is the ADC's effective bits on the RP2350. The datasheet gives 9.2 on page 964, and a minimum of 9 with 9.5 typical on page 1339. The expected answer was the first, and the app gave the second. The other page miss is the STM32F411's lowest supply voltage: the app cited page 64, where a footnote gives the right value, and the expected pages were 63, 1 and 12.

Marking is by simple rules: the key values must be in the answer. It does not notice a missing side note. For example, the BME280 accuracy at -30 °C was right, but the answer left out that the datasheet calls it a target value.

These questions were also used while tuning search, and two of them led to changes in the instructions, so expect lower scores on new questions.

**Search**, right page in the top 5:

| Questions | Score |
|---|---|
| Used while tuning search | 97% (68 of 70) |
| New, written after tuning | 77% (10 of 13) |

The second row is the fairer measure of search. Only the BME280 used search by meaning in these runs; the other three were searched by keyword only. In an earlier run with search by meaning on three datasheets, the scores were 96% and 77%, so it has not raised them so far. RP2350 has two of the three misses in the second row.

On 24 questions about ten chips added by part number, which the project had never seen, keyword search put the right text in the top 5 for 20 (83%). This was a quick check by script, without a person comparing the pages.

Of 46 popular parts tried by name, 39 (85%) downloaded within 20 seconds. The rest were blocked or slow on the maker's side.

## Built-in datasheets

These four have test questions with checked answers.

| Part | Maker | Pages |
|---|---|---|
| BME280 humidity, pressure and temperature sensor | Bosch Sensortec | 60 |
| TPS62840 power converter | Texas Instruments | 45 |
| STM32F411 microcontroller | STMicroelectronics | 151 |
| RP2350 microcontroller | Raspberry Pi | 1,371 |

The PDFs are not in this repository. The scripts download them from the makers and check that they are the expected version.

## Run it

Needs Node 22 or newer and [uv](https://docs.astral.sh/uv/).

    npm install
    npm run prepare-data        # download and read the PDFs, then load the database. RP2350 takes a few minutes
    npm run dev                 # http://localhost:3000

No database setup is needed: without `DATABASE_URL`, it uses a Postgres that runs inside Node. For written answers, copy `.env.example` to `.env.local`, and add a Gemini key. The site then creates the embeddings itself, except for datasheets of 1,000 passages or more, such as RP2350. Those need `npm run embed`.

    npm run try-online          # the site as visitors see it online, http://localhost:3001
    npm test                    # app
    cd prep && uv run pytest    # PDF reading
    npm run eval                # scores

## Known limits

- Diagrams and charts are not read, only the labels printed on them.
- Anything that is a picture in the PDF is missing, such as the BME280 package dimensions.
- Letters in the BME280 formulas on pages 51 and 52 are unreadable, because of how the PDF stores its maths font.
- Some of the 5,000 RP2350 passages were checked only by sampling.
- Tables in datasheets you add are not checked by anyone. Unusual layouts can be read wrongly.
- Online, datasheets are added by dropping a PDF or pasting a link to one. Part numbers work only on your own computer.
- Online, the first PDF needs a download of about 22 MB, for the reader.
- One datasheet at a time, and English questions only.

## Contributing

Found a wrong answer? [Report it with this form](https://github.com/gpradhan07/datasheet-assistant/issues/new?template=wrong-answer.yml). To change the code, read [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence and credits

The code is under the [MIT licence](LICENSE), except `parts.json`. That file is made from the [KiCad symbol libraries](https://gitlab.com/kicad/libraries/kicad-symbols), licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and is shared under the same licence. `cd prep && uv run parts.py` rebuilds it.

Always check the page before you build. Not affiliated with the chip makers.
