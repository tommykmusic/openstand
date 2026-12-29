// Settings, in the app's dialog (the gear in the top bar): how the app looks (src/look.js).
//   dialog("Settings", createSettingsPanel({ look, icon }))

const CHOICES = [
  ["system", "System", "MonitorSmartphone"],
  ["light", "Light", "Sun"],
  ["dark", "Dark", "Moon"],
];

// The line under the three choices, for the one chosen. shown: the look that shows.
export function lookNote(choice, shown) {
  return choice === "system"
    ? `Follows this device’s own setting, which is ${shown} now.`
    : `Always ${choice}, whatever this device is set to.`;
}

export function createSettingsPanel({ look, icon }) {
  const element = document.createElement("div");
  element.className = "settings-panel";
  element.innerHTML = `
    <fieldset class="look-setting" aria-describedby="look-note">
      <legend>Appearance</legend>
      <div class="look-choices">${CHOICES.map(
        ([value, name, picture]) => `
        <label class="look-choice"><input type="radio" name="look" value="${value}">${icon(picture, 17)}<span>${name}</span></label>`,
      ).join("")}
      </div>
      <p class="setting-sub" id="look-note" role="status"></p>
    </fieldset>`;
  const inputs = [...element.querySelectorAll("input")];
  const note = element.querySelector("#look-note");
  const write = () => {
    for (const input of inputs) input.checked = input.value === look.choice;
    const text = lookNote(look.choice, look.shown);
    if (note.textContent !== text) note.textContent = text;
  };
  // After a change the line waits a moment: back on System, the look that was forced still shows first
  // (look.js), and a screen reader would read the wrong one out.
  let waiting = 0;
  const writeSoon = () => {
    clearTimeout(waiting);
    waiting = setTimeout(write, 150);
  };
  for (const input of inputs) {
    input.addEventListener("change", () => {
      look.choose(input.value);
      writeSoon();
    });
  }
  write();
  // The system's own setting, or the choice in another copy of the app, can change while this is open.
  const stop = look.onChange(() => (element.isConnected ? writeSoon() : stop()));
  return element;
}
