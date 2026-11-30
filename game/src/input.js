// Emberfall Vale — keyboard and mouse input. Tracks held keys, click
// positions in world space, and single-press ("just pressed") edges the game
// loop consumes once per frame.

export function makeInput(canvas) {
  const input = {
    keys: new Set(),
    pressed: new Set(), // keys pressed since last consume
    mouseX: 0,
    mouseY: 0,
    mouseWorldX: 0,
    mouseWorldY: 0,
    mouseDown: false,
    clicked: false, // a click since last consume
    clickWorldX: 0,
    clickWorldY: 0,
    anyKey: false,

    // Call once per frame after the game has read the edges.
    endFrame() {
      this.pressed.clear();
      this.clicked = false;
      this.anyKey = false;
    },

    isDown(...names) {
      return names.some((n) => this.keys.has(n));
    },

    justPressed(...names) {
      return names.some((n) => this.pressed.has(n));
    },
  };

  const keyName = (e) => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    return k;
  };

  window.addEventListener('keydown', (e) => {
    const k = keyName(e);
    if ([' ', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) e.preventDefault();
    if (!e.repeat) {
      input.keys.add(k);
      input.pressed.add(k);
      input.anyKey = true;
    }
  });
  window.addEventListener('keyup', (e) => {
    input.keys.delete(keyName(e));
  });
  window.addEventListener('blur', () => {
    input.keys.clear();
  });

  const updateMouse = (e) => {
    const rect = canvas.getBoundingClientRect();
    input.mouseX = e.clientX - rect.left;
    input.mouseY = e.clientY - rect.top;
  };
  canvas.addEventListener('mousemove', updateMouse);
  canvas.addEventListener('mousedown', (e) => {
    updateMouse(e);
    input.mouseDown = true;
  });
  window.addEventListener('mouseup', (e) => {
    updateMouse(e);
    input.mouseDown = false;
  });
  canvas.addEventListener('click', (e) => {
    updateMouse(e);
    input.clicked = true;
    input.clickWorldX = input.mouseWorldX;
    input.clickWorldY = input.mouseWorldY;
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  return input;
}

// Movement vector from held keys, normalised. Returns { x, y } in [-1, 1].
export function moveVector(input) {
  let x = 0;
  let y = 0;
  if (input.isDown('a', 'ArrowLeft')) x -= 1;
  if (input.isDown('d', 'ArrowRight')) x += 1;
  if (input.isDown('w', 'ArrowUp')) y -= 1;
  if (input.isDown('s', 'ArrowDown')) y += 1;
  if (x !== 0 && y !== 0) {
    const len = Math.hypot(x, y);
    x /= len;
    y /= len;
  }
  return { x, y };
}
