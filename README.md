<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://github.com/user-attachments/assets/0aa67016-6eaf-458a-adb2-6e31a0763ed6" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/64034d72-c63f-4ebf-88a5-e6507fbd1797

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Ask AI (RAG)

**Ask AI** lets you upload a PDF and ask questions about it. Answers are generated only from the
document and cite the pages they came from.

How it works — entirely in the browser, no backend:

1. `pdf.js` extracts the text of each page locally.
2. The text is split into overlapping passages (about 1,200 characters each).
3. Passages are embedded with `gemini-embedding-001` (`RETRIEVAL_DOCUMENT`, 768 dimensions) and kept in memory.
4. A question is embedded with `RETRIEVAL_QUERY`, then ranked with hybrid cosine + keyword retrieval.
5. The top passages are sent to `gemini-3.5-flash-lite` (or `gemini-4-hydrogen`) with a strict
   grounding prompt, and the answer is rendered with `[n]` citations you can expand to read the source excerpt.

### API key

The tool uses the **Gemini API free tier**. You can either:

- Set `GEMINI_API_KEY` in `.env.local` before building (a key bundled into a public site is visible to
  every visitor, so this is best for personal/local use), or
- Leave it unset and let each visitor paste their own key from
  [Google AI Studio](https://aistudio.google.com/api-keys). The key is stored in `localStorage` and sent
  directly to Google.

Only the question and the retrieved passages leave the browser; the PDF itself is never uploaded.
On the free tier Google may use submitted content to improve its products, so the Ask AI screen shows a
privacy notice. Passwords, encrypted PDFs without a text layer, and scanned documents cannot be indexed
until they have selectable text.

