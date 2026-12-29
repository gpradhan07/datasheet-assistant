/** Is this the public site? There visitors read PDFs in their own browser, and answers are limited per day.
 * Vercel sets VERCEL. ONLINE=1 tries the same on your own computer: npm run try-online */
export const online = () => Boolean(process.env.VERCEL) || process.env.ONLINE === "1";
