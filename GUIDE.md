# Guide: run it, understand it, test it

## 1. Run it

In a terminal, inside this folder:

    npm run dev

Open http://localhost:3000. Press Ctrl+C in the terminal to stop.

It works without any key or account, but then it shows the closest text instead of a written answer. For written answers, do step 3.

## 2. Use it

**Page 1: drop your PDF.** Drop it anywhere on the page, or click to choose it. The app checks it on the same page:

1. Does it open, and can its text be read? Scans and locked PDFs are refused.
2. Is it a datasheet? It shows what it found and on which page.
3. Then it reads every page. A 4-page PDF takes about 3 seconds, a 68-page one up to 40 seconds.

If all is well, page 2 opens by itself. If the PDF does not look like a datasheet, you choose: another PDF, or **Use it anyway**. A short product brief can be used too, but it leaves out most exact values. The same PDF opens at once the next time, unless you deleted it: then it is checked again.

**Page 2: ask.** The PDF is on the left, with small pictures of its pages. The chat is on the right, with the question box in the middle and four suggestions under it. After your first question the box moves to the bottom. The suggestions are made from the tables and text of that PDF, and they go away after your first question. After each answer the PDF moves to the right page and marks the place. Click another page button to see the other places. Drag the line between the PDF and the chat to change their widths. When the PDF gets too narrow, only its small pages stay. Click one, or **Show PDF**, to open it again. The thumbs under an answer save if the response was good or bad. Open **Ratings** at the top right of the start page to see them all, bad ones first. The copy button under an answer copies it with its page numbers. The pencil next to a question lets you change it and ask again. You can ask short follow-ups, such as "and at 85 °C?" or "what is the maximum?". The line **About:** shows which question the app thinks you mean. The chat is saved in your browser (the last 30 answers), so it is still there when you come back. **New chat** at the top empties it, and **Undo new chat** brings it back until you ask something new.

**No PDF?** Use the box under the drop area on page 1. Type a part number such as `RP2040`, or paste a link to a PDF. The app knows about 19,000 parts. Some makers' websites block automatic downloads. Then open the link in your browser, save the PDF, and drop it.

Four datasheets are already there: BME280, TPS62840, STM32F411 and RP2350. Type the name in the same box to open one.

**My PDFs** at the top right of the start page lists every PDF in the app. You can open them, delete the ones you added, and mark them as private.

**Private files.** Each question normally sends the matching parts of the PDF to Google. For a company or confidential file, turn on **Private**, at the top of page 2 or in **My PDFs**, before you ask anything. Then nothing from that PDF goes to Google or Groq. You see the matching pages instead of a written answer. The switch cannot take back what was sent before you turned it on. The app remembers it, even if you delete the PDF and drop the same file again.

**Delete** at the top of page 2 also removes a PDF you added.

## 3. Turn on written answers (free, about 10 minutes)

1. Open https://aistudio.google.com/apikey and create a key. Do not turn on billing.
2. Make your settings file:

       cp .env.example .env.local

3. Open `.env.local` and put your key after `GEMINI_API_KEY=`. Save it. Never share this file. Git already ignores it.
4. Stop the website (Ctrl+C) and run `npm run dev` again. Written answers work now.

**A backup for busy days (optional).** Make a free key at https://console.groq.com/keys and put it after `GROQ_API_KEY=` in `.env.local`. When Gemini is busy, too slow or used up, the site then asks Groq, a different company with its own free limit. Its answers go through the same checks. The free plan gives 200,000 tokens a day, which is about 37 questions, and one question a minute. Long questions are sent with fewer passages. The site says that questions can go to Groq.

The website then also prepares search by meaning, by itself, for datasheets that come from a public link, except very large ones. This sends every page to Google, so it never happens by itself for a PDF you drop. Such a PDF is searched by keyword. When the daily limit is used up, it continues the next day if the website is running. Until a datasheet is ready, it is searched by keyword only.

RP2350 is very large, so you start that one yourself. Stop the website and run `npm run embed`. Google's free limit is 1,000 passages a day and RP2350 has about 5,000, so run it once a day for about 6 days. It continues where it stopped. Chips you add wait on those days, because they share the same limit.

Most answers take 2 to 6 seconds, and nearly all of that is waiting for Google's free service. When one model needs more than 2 seconds, the site asks a second one too and uses the first good answer. When all of them are busy, it can take longer, or the site shows the closest passages and asks you to try again.

## 4. Test it by hand

Open the chip (type its name in the box on page 1), ask the question, and compare. **Page** is the page button you should see under the answer.

| Chip | Question | Right answer | Page |
|---|---|---|---|
| BME280 | What is the maximum supply voltage? | 3.6 V | 8 |
| BME280 | What is the I²C address when SDO is connected to GND? | 0x76 | 32 |
| TPS62840 | What is the thermal resistance of the DGR package? | 54.4 °C/W | 6 |
| STM32F411 | How many erase cycles can the flash memory take? | at least 10 kcycles (10,000) | 94 |
| RP2350 | How many GPIO pins does the RP2350B have? | 48 | 14 or 539 |
| BME280 | How many samples can the FIFO store? | Not found in this datasheet | none |
| STM32F411 | Does it have an Ethernet interface? | Not found in this datasheet | none |

- **Without a key** you see the closest text or table row, and several page buttons. The right page should be one of them. The last two questions then show passages that do not hold an answer, because only the written-answer step can say "Not found".
- **With a key** you see a short answer, an explanation, and the page. The matching row of the datasheet is highlighted.

Also try:

- Add a chip you know, and ask something you already know the answer to.
- Type a made-up part number such as ZZZ999. The app should say it found nothing.
- Click another page button. The datasheet text below it changes.
- Click "Open page 8 in the PDF". The maker's PDF opens at that page, so you can check the number yourself.
- Make the window narrow like a phone, and switch the Mac between light and dark mode.

## 5. Test it by script

`npm run ask`, `npm run load` and `npm run embed` need the website to be stopped first, because the local database allows one program at a time. The others can run any time.

| Command | What it does |
|---|---|
| `npm test` | 166 checks on search, answers, page checking, limits, finding parts and safe downloads. Uses a stand-in for Gemini, so it needs no key |
| `cd prep && uv run pytest` | 55 checks that the PDF data is right |
| `npm run eval -- --search` | Is the right page in the top 5? Works without a key too |
| `npm run eval` | With a key: marks the written answers to all 53 questions. If the free limit stops it, run it again the next day |
| `npm run ask -- bme280 "your question"` | Ask from the terminal |

## 6. How it works

**Once per datasheet, on this Mac (no AI):**

1. The app looks the part number up in a public parts list from KiCad, a free circuit design program, and downloads the PDF from the link there.
2. A script reads the PDF page by page. Tables keep each value together with its column name, for example "Parameter: Supply voltage; Max: 3.6; Unit: V".
3. The text is cut into passages. Each one remembers its page number.
4. The passages go into the database. With a key, Gemini also turns each one into numbers that describe its meaning.

**Every time someone asks:**

1. Search finds the 12 best passages, by keyword and by meaning. When they point to a table, such as "see Table 7-1", that table comes along.
2. Gemini gets only those passages and the question. It is told to use nothing else, and to say so when the answer is missing.
3. The code checks the reply. The page must be one that was really sent to Gemini. Every number must be printed in the cited text, with the same digits, sign and unit, and in the right row and column. If not, the next model is asked. An answer that still does not pass is not shown: you see the matching pages instead.
4. The site shows a short answer, an explanation, and a list when there are several values. On the left, the PDF moves to the page and marks the matching row.

If the free limit runs out, the site shows the best passages instead of an error.

## 7. Explain it in one minute

> Chip datasheets have hundreds of pages, and engineers lose time looking for one number. A normal chatbot can invent that number. In my app you drop the PDF. It checks that it is a datasheet, reads it, and answers only from that document. It marks the exact place in the PDF, and says "Not found" when the answer isn't there. The hard part was tables, because most answers are in them, so I wrote a reader that keeps every value with its column name. Search uses keywords and meaning together, because pin names need exact words and people's questions often don't. The code then checks the AI's page numbers and values before showing them. I measure it with 53 questions whose answers were checked against the PDFs. It got 42 of 43 answers right, and said "Not found" for all 10 questions that have no answer in the datasheet.

## 8. Put it online

**What visitors can do.** They drop their own PDF or paste a link to one, see it on the left and ask on the right, as you do. Their browser reads the PDF, not the server, so a dropped PDF is never uploaded. A PDF from a link goes through the server, which keeps nothing. For each question, only the question and the matching passages go to the server and to Google. The PDF and the chat stay in that visitor's browser, and nobody else sees them. With **Private** on, nothing is sent.

**Try it first on your Mac:**

    npm run try-online

Open http://localhost:3001. This is the site as visitors will see it.

**Then put it online:**

1. Create a free database at https://neon.tech and put its connection string in `.env.local` after `DATABASE_URL=`.
2. Stop the website, then run `npm run load -- --online`. It copies the built-in datasheets to Neon. PDFs you dropped and private PDFs are left out.
3. Push this folder to GitHub. `.env.local` and the PDFs stay on your Mac.
4. In https://vercel.com, import the repository and add `GEMINI_API_KEY` and `DATABASE_URL` under Environment Variables, and `GROQ_API_KEY` if you use the backup. Choose the free Hobby plan. It is for personal projects only, not for a company.
5. Open the live link on your phone and repeat the tests in part 4.

**Limits, so that it stays free:**

| Limit | Standard value | Setting |
|---|---|---|
| Written answers for each visitor in a day | 20 | `QUESTIONS_PER_VISITOR` |
| For each network, such as one office | 200 | `QUESTIONS_PER_NETWORK` |
| For the whole site | 400 | `QUESTIONS_PER_DAY` |
| PDFs opened with a link: each visitor, network, whole site | 20, 60, 300 | `LINKS_PER_VISITOR`, `LINKS_PER_NETWORK`, `LINKS_PER_DAY` |

So 20 visitors can ask 20 questions each. Google also has its own limits: about 30 answers a minute, and a number each day that you can see at https://aistudio.google.com/rate-limit. When many people ask at once, some wait up to a minute. When a limit is used up, visitors see the matching pages instead of a written answer. Your own questions on your Mac use the same Google key, so they count too.

**Good to know:**

- The first PDF takes a little longer, because the browser first downloads the reader (about 22 MB). After that it is kept.
- Links must open the PDF itself, not a web page about it. Some makers block downloads by programs. Then the site asks the visitor to save the PDF and drop it.
- A question can be asked while a long PDF is still being read. The pages that fit it are read first. If the answer is not there, the site reads the rest before it says "Not found".
- The same question about the same PDF is answered from the browser and uses no written answer. Delete the PDF, and its answers go too.
- "The written answer did not pass the check" means: the number was not in the PDF like that, for example from another row or rounded. The matching pages are shown instead. Look for the value there, or ask again.
- "The datasheet prints … in the typical column, but the condition beside it says …" means: the datasheet itself can be read in two ways. The site shows both and does not choose.
- Visitors cannot add a PDF by part number.
- The Ratings page and the thumbs for dropped PDFs exist only on your Mac.

## Where things are

| Folder | What is inside |
|---|---|
| `prep/` | Python: download, read and cut the PDFs |
| `lib/` | Search, Gemini, the backup at Groq, answer checking, database, limits |
| `app/`, `components/` | The website |
| `scripts/` | The commands in part 5 |
| `parts.json` | The list of parts and their datasheet links |
| `questions/` | Test questions with answers and pages |
| `data/` | PDFs and database, only on your Mac |
