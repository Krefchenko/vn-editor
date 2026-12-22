// The “How to write a story” window. Plain HTML, shown in the dialog window.
export const HELP = `<h2>How to write a story</h2>
<p>A story is a list of scenes. Each scene plays its steps in order. Everything is saved on this device as you go.</p>

<h3>Several stories</h3>
<ul>
<li><b>My stories</b>, at the bottom of the story menu (⋯), lists every story on this device. Choose one to open it.</li>
<li><b>New story</b>, <b>Open a zip</b> and <b>Sample story</b> are at the bottom of My stories. A zip opens as a story of its own, and the story you are working on stays as it is.</li>
</ul>

<h3>Scenes and chapters</h3>
<ul>
<li>Add scenes with <b>Add scene</b> under the scene list. Chapters are added from the story menu (⋯) at the bottom of that list.</li>
<li>The scene options (⋯ beside the title) can start the story here or move a scene.</li>
<li>“When this scene ends, go to” chooses the next scene. Leave it empty to end the story.</li>
<li><b>Cards</b> and <b>Text</b>, at the top of a scene, switch between the steps as cards and the whole scene as plain text.</li>
<li><b>Notes to self</b>, at the top of a scene, is for your own reminders. Players never see it. Tap the line to write one.</li>
</ul>

<h3>Dialogue</h3>
<p>Type in a text box. Return adds another text box to the same group. Return on an empty last box starts a new group. Start a group with a speaker from <b>New group</b> at the bottom of the list.</p>
<p>To paste a script, copy two or more lines such as “Mia: Hello” and paste them. Each line goes to its speaker, and a run of the same speaker makes one group. A line without a name stays with the current speaker.</p>

<h3>Characters, backgrounds and sound</h3>
<ul>
<li>Add characters, pictures and sounds in the <b>Library</b>. A character can have several poses, such as happy or upset.</li>
<li><b>Mood</b>, at the top of a scene, gives its picture one of these looks: Normal, Dim, Dark, Cold or Off-kilter.</li>
<li><b>Show</b> puts a character on stage in a place: Left, Middle or Right. <b>Hide</b> takes them off. A newcomer replaces whoever stood in that place.</li>
<li><b>Sound</b> plays a sound once. Music is chosen in the scene or group settings.</li>
</ul>

<h3>Choices and variables</h3>
<p>A <b>Choice</b> asks the player something. Each option goes to a scene, or carries on below if left empty. A <b>Variable</b> step adds to a number or sets it. <b>Jump</b> goes to another scene. Options and jumps can also depend on a rule. A choice can have a <b>Time limit</b>. An option can also be offered only once.</p>
<p><b>Example from the sample story.</b> Mia has a variable called <i>mia_trust</i>, starting at 0. In “What do you tell Mia?”, the option “I wanted to surprise you.” goes to a scene where a Variable step adds 1 to <i>mia_trust</i>. To show a later option only to a trusting Mia, choose it and set “Only if mia_trust is at least 2”.</p>

<h3>Asking the player’s name</h3>
<p>An <b>Ask</b> step lets the player type a short answer into a variable. Put the variable’s name in braces to use it in any line, such as <code>Hello, {player_name}</code>. If the player types nothing, the default is used.</p>

<h3>Bold, italic, pauses and effects</h3>
<p>Wrap words in <code>**two stars**</code> for bold and <code>*one star*</code> for italic. A <b>Pause</b> waits a set number of seconds, then carries on. A tap carries on sooner. An <b>Effect</b> shakes or flashes the picture, or fades through black. Sounds and effects play without stopping the story.</p>

<h3>Minigames</h3>
<p>A <b>Gameplay</b> step hands over to a game made in Godot, such as <i>fishing_minigame</i>. Its <b>Settings for the game</b> are names with a number, some text or a variable, and the game reads them when it starts. In the preview, a panel shows those settings and you type the result. The result can be saved to a variable.</p>

<h3>Testing and the Check page</h3>
<p><b>Play from here</b> plays the story from the selected step. <b>Check</b> lists what stops a story working: scenes nobody can reach, missing text, and missing pictures or sounds. Tap an item to go to it.</p>

<h3>Notes from a reader</h3>
<p>Under <b>Make a copy to share</b>, choose <b>For friends to test</b>. Each line of that copy has an <b>Unclear?</b> button, so a friend can mark the lines that confuse them. They can add a reason, then share the list as a message. Paste the message into <b>Notes from a reader</b> in the story menu (⋯). Each line opens at its box, and says “changed since” if it has been edited. Tap <b>Done with this one</b> when it is sorted. Choose <b>Just to read</b> for a copy without the buttons.</p>

<h3>Getting it into Godot</h3>
<ul>
<li>Export a zip, then in Godot choose Project, Tools, <b>Import story zip</b>, and pick the file.</li>
<li>Or sync with GitHub, then in Godot choose Project, Tools, <b>Get story changes from GitHub</b>.</li>
</ul>

<h3>Keyboard shortcuts</h3>
<table>
<tr><th>Key</th><th>What it does</th></tr>
<tr><td>Return</td><td>Adds a text box, or starts a new group on an empty one. Confirms a dialog.</td></tr>
<tr><td>Shift Return</td><td>New line inside a text box</td></tr>
<tr><td>Backspace in an empty text box</td><td>Removes it, if there is more than one box</td></tr>
<tr><td>Option or Alt with 1 to 9</td><td>Switches to that speaker</td></tr>
<tr><td>Cmd or Ctrl with Z</td><td>Undo</td></tr>
<tr><td>Cmd or Ctrl with Shift and Z</td><td>Redo</td></tr>
<tr><td>Escape</td><td>Closes a menu or dialog, or stops the preview</td></tr>
</table>`;

// The cheat sheet for Text mode. Short, with examples.
export const TEXT_HELP = `<h2>Writing a scene as text</h2>
<p>Type the scene the way it plays. Each line is one text box.</p>
<ul>
<li>A plain line is narrator text. Lines below it, with no gap, go in the same group.</li>
<li><b>Mia: Hello.</b> starts a line by Mia. Add a pose and place in brackets: <b>Mia (Shy, left): Hello.</b></li>
<li>An empty line ends the group.</li>
<li><b>@background Café</b>, <b>@show Mia (Shy, left)</b>, <b>@hide Mia</b>, <b>@sound Door bell</b>, <b>@wait 1.5</b>, <b>@effect shake</b>.</li>
<li><b>@set points 3</b> and <b>@add points 1</b> change a variable. <b>@ask name: What’s your name?</b> asks the player.</li>
<li><b>@jump cafe if points >= 2</b> goes to another scene. <b>@next river</b> sets where the scene ends.</li>
<li><b>@play dice_roll (sides 4, name "Mia", gold {gold}) -> roll</b> runs a gameplay step. The settings go in brackets, a variable in braces, and the result is saved in <b>roll</b>.</li>
<li><b>? What now?</b> starts a choice. Then <b>- Stay -> cafe</b> and <b>- Leave</b> (no target carries on below).</li>
<li><b>- Ask about the bus. -> bus_talk once</b> hides that option after the player has picked it.</li>
<li><b>? What do you say? (5 seconds, then 2)</b> gives the choice a time limit. When it runs out, option 2 is taken. Leave out <b>then 2</b> to carry on below instead.</li>
<li>Start a line with a backslash, <b>\\@not a command</b>, to write it as text.</li>
</ul>
<p>Lines that can’t be understood are kept as narrator text, and listed under the script.</p>`;
