# Datasheet Assistant

Ask a question about a long chip datasheet and get the answer with its page number. If the answer is not there, it says so instead of guessing.

**Type:** LLM with RAG
**Status:** The website works on this Mac, with written answers measured on 53 questions. Drop any datasheet and ask. Still to do: put it online. See [GUIDE.md](GUIDE.md)

## Why this project

Datasheets run to hundreds of pages, and engineers lose time searching them for one number. A normal chatbot can invent that number. This one answers only from the document and shows the page, so the reader can check it.

## What the user can do

1. Drop a datasheet PDF. The app checks on the same page that it is a readable datasheet. A part number or a link works too
2. See the PDF on the left and a chat on the right
3. Click a suggestion or type a question in plain English, for example "What is the maximum supply voltage?"
4. Read a short answer, and see the row or line it comes from marked in the PDF
5. See "Not found in this datasheet" when the answer is not there

## How it works

    Prepare (once per datasheet)
    PDF -> text and tables by page -> chunks -> embeddings -> PostgreSQL

    Answer (every question)
    Question -> search by meaning and by keyword -> best chunks -> LLM -> answer with pages
                                                        |
                                              nothing relevant: "Not found"

- **Keyword search matters.** Part numbers and pin names such as `VDD_IO` are often missed by meaning search alone, so both are used.
- **Every chunk keeps its page number.** The app checks that each page the LLM cites was really among the chunks it was given.
- **Tables are the hard part.** Most datasheet answers sit in tables, so rows must stay together with their column names.

## Tools

| Part | Choice |
|---|---|
| Website and API | Next.js, TypeScript, on Vercel |
| PDF reading and preparation | Python 3.12 with pdfplumber, run on the Mac. No PyTorch, which no longer supports Intel Macs |
| Database | PostgreSQL with pgvector, on the Neon free plan (1 GB per project when checked in December 2026). On the Mac, a Postgres that runs inside Node, with no setup |
| LLM | Gemini Flash on the free tier. `gemini-3.6-flash` first, then `gemini-3.1-flash-lite` and `gemini-3.5-flash-lite` when it is slow, busy or its limit runs out. Changing it is one setting |
| Embeddings | `gemini-embedding-2` on the free tier. Changing it means processing every PDF again |

**Cost:** $0. Billing stays off on the Gemini account. There is no model training in this project.

**Privacy:** Google uses free-tier content to improve its products, so the website must tell visitors.

## Datasheets

| Part | Maker | Pages | Status |
|---|---|---|---|
| BME280 humidity, pressure and temperature sensor | Bosch Sensortec | 60 | Loaded. 14 tables and all 15 questions checked against the page images |
| TPS62840 power converter | Texas Instruments | 45 | Loaded. 13 questions |
| STM32F411 microcontroller | STMicroelectronics | 151 | Loaded. 12 questions |
| RP2350 microcontroller | Raspberry Pi | 1,371 | Loaded. 13 questions. Tables checked by sampling only |

## Test questions

They live in `questions/`, one file per datasheet. The first page listed holds the main answer, and any other pages also support it. `answer` is empty when the right reply is "Not found". `checked_by` says who compared the question with the PDF pages.

`questions/search/` holds extra questions used to tune search. `questions/unseen/` holds questions written after tuning. Do not tune on those, or the score stops being fair.

## Commands

[GUIDE.md](GUIDE.md) lists the everyday commands. To work on one PDF, run these inside `prep/`:

    uv run download.py bme280   # get the PDF from the maker
    uv run extract.py bme280    # PDF -> data/extracted/bme280.json
    uv run review.py bme280     # page for checking tables by eye
    uv run split.py bme280      # -> data/chunks/bme280.json
    uv run pytest               # checks on the extracted data

Then `npm run load` in the main folder.

## Steps

- [x] **1. Decide.** Datasheets, models and $0 budget.
- [x] **2. Write the test questions first.** About 50, with the right answer and page. Include at least 10 whose answer is not in the datasheet.
- [x] **3. Read the PDFs.** Text and tables, page by page. Check 10 tables by hand.
- [x] **4. Search.** Store the chunks and measure how often the right page is in the top 5 results.
- [x] **5. Answer.** Connect the LLM, with page numbers and the "Not found" reply. Works with a real Gemini key.
- [x] **6. Measure and improve.** Run all the test questions after every change and write down the scores.
- [x] **7. Website.** Clean design that works on a phone, with example questions to click.
- [ ] **8. Launch.** Limit questions per visitor (done), deploy, then test the live link.
- [x] **9. README.** Written, with the measured scores.

## What we measure

| Question | Score | First target |
|---|---|---|
| Is the right page in the top 5 results? | Hit rate at 5 | 90% |
| Is the answer correct? | Correct answers | 85% |
| Is the cited page right? | Correct pages | 95% |
| Does it refuse when the answer is not there? | Correct refusals | 90% |

These are targets, not results. Only measured scores go in the README.

Measured so far, keyword search only: hit rate at 5 is 97% (68 of 70) on the questions used for tuning and 77% (10 of 13) on unseen ones.

## Rules

- Public datasheets only. No company or confidential files.
- Link to the maker's PDF instead of hosting a copy. The PDF is shown inside the app only on the computer that runs it. The hosted site shows the text of the page and a link.
- API keys stay in `.env.local`, which never goes to Git.

## Known gaps

- BME280 pages 51 and 52: letters in the formulas are unreadable, because the PDF's maths font does not say which letter is which.
- Diagrams and charts are not read, only the labels printed on them.
- Content that is a picture in the PDF is missing: the BME280 soldering profile (page 45), package dimensions (42), landing pattern (43) and tape dimensions (46).

## Not in the first version

User accounts, adding datasheets on the hosted site, chat history, comparing two datasheets.

## Done when

The live link works on a phone, the scores are in the README, the repo is public with no keys in its history, and the link is on the portfolio.
