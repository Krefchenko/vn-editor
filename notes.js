// The message a test reader sends from a copy, and how the editor reads it back. webplayer.js puts
// this file in every copy, so it can only use what text.js defines.

// A piece of text on one line, as the message needs it.
export const oneLine = text => String(text).replace(/\s+/g, ' ').trim();

// Names in the message have no curly quotes, so the first ': “' is always the one before the line.
const name = text => oneLine(text).replace(/[“”]/g, '');

// One unclear line to a bullet. The box id in brackets lets the editor find the box again, even when the line has changed.
export function shareText(title, marks) {
  const count = marks.length === 1 ? '1 unclear line' : `${marks.length} unclear lines`;
  const bullets = marks.map(m => {
    const who = m.speaker ? `, ${name(m.speaker)}` : '';
    const why = m.why ? ` Why: ${oneLine(m.why)}` : '';
    return `• ${name(m.title)}${who}: “${oneLine(m.line)}” [${m.id}]${why}`;
  });
  return [`${oneLine(title)}, ${count}`, ...bullets].join('\n');
}

// Finds the bullets in a message, wherever they sit among other words.
export function parseShare(message) {
  return message.split(/\r?\n/).flatMap(line => {
    const m = line.match(/: “(.*)” \[(t[0-9a-z]+)\](?: Why: (.*))?$/);
    return m ? [{ id: m[2], text: oneLine(m[1]), why: oneLine(m[3] ?? '') }] : [];
  });
}
