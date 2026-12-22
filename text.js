// Writers can use **bold** and *soft* (italic) in their text. Godot has the same rules in
// addons/vn_player/vn_text.gd.

const BOTH = /\*\*\*(\S(?:.*?\S)?)\*\*\*/g, BOLD = /\*\*(\S(?:.*?\S)?)\*\*/g, SOFT = /\*(\S(?:.*?\S)?)\*/g;

// Takes text that is already escaped for HTML.
export const toHtml = escaped => escaped.replace(BOTH, '<strong><em>$1</em></strong>').replace(BOLD, '<strong>$1</strong>').replace(SOFT, '<em>$1</em>');

// For anywhere that can't show formatting.
export const plain = text => text.replace(BOTH, '$1').replace(BOLD, '$1').replace(SOFT, '$1');
