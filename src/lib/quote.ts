/** A question about a passage is stored as a Markdown quote followed by the question. */
export function joinQuote(quote: string, question: string): string {
  if (!quote) return question;
  return `${quote.replace(/^/gm, '> ')}\n\n${question}`;
}

export function splitQuote(content: string): { quote: string; question: string } {
  const lines = content.match(/^(?:> .*(?:\n|$))+/)?.[0] ?? '';
  return {
    quote: lines.replace(/^> /gm, '').trim(),
    question: content.slice(lines.length).trim(),
  };
}
