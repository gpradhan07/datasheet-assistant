# Datasheet Assistant 1.0

**Try it: https://datasheet-assistant-ten.vercel.app**

Released 31 December 2026. Free, with no account.

Drop a chip datasheet, ask a question in plain English, and get a short answer with its page number. The app marks the exact row or line in the PDF. If the datasheet doesn't say, the app tells you so instead of guessing.

![Start page with the heading "Ask any chip datasheet", a box to drop a PDF, a field for a link, and five example chips.](docs/release/1-start.png)

## The problem

A datasheet can have hundreds of pages, and an engineer often needs just one number from it. Searching takes time. A general chatbot is quick, but it can invent the number, and a wrong voltage can destroy a board.

So this app follows one rule: **no number without its proof.** Every value must be printed in the document, in the right row and column, or it is not shown.

## See it work

### 1. Drop a PDF

The app checks that the file is a readable datasheet, then opens it next to a chat. You can ask while it is still reading. No PDF at hand? Paste a link, or click one of the five example chips.

![The DS3231 datasheet open on the left. On the right a question box, and a bar that says "Reading page 18 of 20. You can already ask."](docs/release/2-reading.png)

### 2. Ask

The answer comes first, then one sentence of explanation, then the page. The PDF moves to that page and marks the line, so you can check it at a glance.

![The question "What is the I2C address when SDO is connected to GND?" with the answer 0x76. Page 32 of the BME280 datasheet is open, with the matching line marked in yellow.](docs/release/3-answer.png)

You can go on with short questions such as "and at 85 °C?", change a question, or copy an answer with its page number.

### 3. When there is no answer

![The question "Does it have an Ethernet interface?" with the reply "Not found in this datasheet".](docs/release/4-not-found.png)

### 4. Private mode

Turn on **Private** and nothing about your questions leaves the browser. You get the matching rows and pages instead of a written answer.

![Private is on. The table row for the supply voltage is shown as 2.3 V minimum, 3.3 V typical and 5.5 V maximum, and marked in the PDF.](docs/release/5-private.png)

### 5. On a phone

<img src="docs/release/6-phone.png" width="300" alt="The app on a phone: the DS3231 accuracy from 0 to 40 °C is ±2 ppm, from page 1.">

<sub>Pictures 1, 2 and 5 show the live site. The others show the same version running on a computer.</sub>

## How it works

This is retrieval-augmented generation (RAG): the app first finds the right passages, then a language model writes an answer from those passages only.

```mermaid
flowchart TB
  subgraph B["Visitor's browser"]
    A[Drop a PDF] --> C[Check: is it a datasheet?]
    C --> D[Read pages and tables]
    D --> E[Cut into passages with page numbers]
    E --> F[Find the 12 best passages]
    K[Show the answer and mark it in the PDF]
  end
  subgraph S["Server on Vercel"]
    G[Daily limit] --> H[Gemini writes the answer]
    H -. busy or used up .-> I[Groq writes it]
    H --> J[Check every number, row, column and page]
    I --> J
  end
  F -- question and passages --> G
  J --> K
  N[(Neon Postgres)] --- G
```

**Reading.** Most answers are in tables, and tables are hard to read by program. The reader is written in Python and runs inside the browser. It keeps each value together with its row, column, unit and condition. It handles headings over several rows, headings printed sideways, merged cells, and tables that go on over the next page.

**Searching.** A keyword search picks the 12 passages that fit the question best. When a passage says "see Table 7-1", that table comes along. The example chips are also searched by meaning, as far as they have been prepared for it.

**Writing.** Three Gemini models are tried, then one from Groq as a backup. They get only the question and the passages, and must name the passage they used.

**Checking.** Code checks the reply, not another AI:

- The named passage must be one that was really sent.
- Every number must be printed there, with the same digits, sign and unit.
- A maximum must come from the maximum column, and from the row that was asked about.
- When a table can be read in two ways, both readings are shown.

If a reply fails, the next model is asked. If none passes, you see the matching pages and no written answer.

## Where your data goes

| | Normal | Private on |
|---|---|---|
| The PDF you drop | Stays in your browser | Stays in your browser |
| Your question, the matching passages, and for a follow-up the questions before it | Through our server to Google or Groq. Our server does not keep them | Not sent |
| File name and part numbers in the PDF | To our server, to find the chip's name. Not kept | The same, because this happens when the PDF is opened |
| Your chat | Stays in your browser | Stays in your browser |

The five example chips are different: they are in our database, and good answers about them are saved with the question, but not with who asked. For the daily count, the server stores a random visitor number and the network address, both only in scrambled form.

A PDF opened with a link passes through the server, which does not keep it. Google may use free-tier content to improve its products, so don't use the normal mode for confidential files.

## Test results

Each test has new questions about ten datasheets, asked in the app like a visitor would, and compared with the PDF pages.

| Test | Questions | First run | After the fixes, 30 December |
|---|---|---|---|
| 1 | 50 | 49 (98%) | 50 (100%) |
| 2 | 50 | 38 (76%) | 49 (98%) |
| 3 | 50 | 50 (100%) | 50 (100%) |
| 4 | 100 | 96 (96%) | 94 (94%) |
| **All** | **250** | **233 (93%)** | **243 (97%)** |

How to read this:

- **The first run is the fairer number.** Those questions were new to the app. The fixes were made after seeing the mistakes, so the last column is not a test on new questions.
- **Test 4 went down in the last full run.** Three of its six misses came from Gemini being busy. The others were one right value that was refused, one table that was read wrongly, and one maximum given as a typical value. These causes have been fixed since, but **the complete tests have not been repeated on the released version.**
- An AI assistant marked the answers against the PDFs. No independent person has checked the marks yet. One question in Test 4 can be read in two ways and is waiting for that.

In the last run of Test 4, half of the answers came within 3.5 seconds, and 95% within 14 seconds. Most of that time is waiting for the free AI service.

221 automatic checks also cover the reader, the search, the answer checks and the limits.

## Limits

- **20 written answers a day** for each visitor, and 400 for the whole site. The count starts again at midnight UTC. After that you see the matching pages. The free limits of Google and Groq can end sooner.
- PDFs up to 60 MB and 1,500 pages. The first PDF takes longer, because the browser downloads the reader once (about 22 MB).
- Scans can't be read. Diagrams and charts are not understood, only the labels printed on them.
- One datasheet at a time, with questions in English.
- Some makers block downloads by link. Save the PDF and drop it instead.
- **Always check the marked page before you build.** The app can still be wrong.

## Built with

| Part | Tool |
|---|---|
| Website and server | Next.js 16, React 19 and TypeScript, on Vercel |
| PDF view | PDF.js |
| PDF reader | Python with pdfplumber, in the browser with Pyodide |
| Database | PostgreSQL with pgvector, on Neon. It holds the example chips and the daily counts |
| Written answers | Google Gemini, with `gpt-oss-120b` on Groq as the backup |

Everything runs on free plans.

## More

- [README.md](README.md): the technical details and more measurements
- [GUIDE.md](GUIDE.md): run it on your own computer
- [CONTRIBUTING.md](CONTRIBUTING.md): report a wrong answer or send a change
- [LICENSE](LICENSE): MIT, except the parts list, which comes from KiCad under CC BY-SA 4.0

Not affiliated with the chip makers. The datasheets in the pictures belong to Bosch Sensortec and Analog Devices.
