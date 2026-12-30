# Contributing

Thank you for helping. You don't need to write code: a good report of a wrong answer is just as useful.

## Report a wrong answer

[Fill in the form](https://github.com/gpradhan07/datasheet-assistant/issues/new?template=wrong-answer.yml). It asks for the datasheet link, your question, the answer you got, and the right answer with its page.

Use only public datasheets. Everything you post here can be seen by anyone.

For other bugs and ideas, [open an issue](https://github.com/gpradhan07/datasheet-assistant/issues/new/choose).

## Change the code

For anything bigger than a small fix, open an issue first, so that we agree on the idea before you spend time on it.

1. Fork the repository, clone your fork, and make a branch.
2. Install [Node](https://nodejs.org) 22 or newer and [uv](https://docs.astral.sh/uv/), then:

       npm install
       npm run dev

   Open http://localhost:3000 and drop a datasheet. No account or key is needed: without a key the app shows the matching passages instead of a written answer.
3. For written answers, copy `.env.example` to `.env.local` and add your own free [Gemini key](https://aistudio.google.com/apikey).
4. Make your change, and add a test for it.
5. Run the checks. They need no key:

       npm test
       npm run typecheck
       npm run build
       cd prep && uv run pytest

   Some Python tests are skipped until you run `npm run prepare-data`, which downloads the four built-in datasheets. Stop the website before you run it.
6. Open a pull request. Say what was wrong, what you changed, and how you tested it. The same checks then run on GitHub.

## Rules

- **No fixes for one chip.** A change must follow from the layout of a table or the words of a question, never from a part number or a known answer. Test it with datasheets from different makers.
- **A wrong number is worse than no answer.** When the app is not sure, it shows the matching pages. Please don't loosen a check to get more answers.
- **Keep values as printed.** No rounding, and no change of unit or sign.
- **Don't tune on `questions/unseen/`.** Those questions measure the app fairly only while nobody works towards them.
- **No PDFs in the repository.** Link to the maker's file. No company or confidential documents, in tests either.
- **No keys.** They belong in `.env.local`, which Git ignores. If you publish one by mistake, delete it at the provider. Removing it from Git is not enough.

## Where things are

| Folder | What it holds |
|---|---|
| `prep/` | Python: reads PDFs, keeps tables together, cuts them into passages |
| `lib/` | Search, questions to the model, and the checks on each answer (`claims.ts`) |
| `app/`, `components/` | The website |
| `tests/`, `prep/test_*.py` | The checks |
| `questions/` | Test questions with their answers and pages |

[README.md](README.md) explains how it works, and [GUIDE.md](GUIDE.md) how to use it.

## Licence

By contributing, you agree that your work is shared under the [MIT licence](LICENSE).
