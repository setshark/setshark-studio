// Help page: how to put the SetShark overlay on stream with OBS. Short numbered steps with a drawing of OBS's
// Browser source window, then a fold-out FAQ. Opened from the Overlay page ("How to add it to OBS") and the nav.
export function helpPage(ctx) {
  const { h } = ctx;
  const step = (n, title, ...body) => h('li', { class: 'hpstep' }, h('span', { class: 'hpn' }, String(n)), h('div', {}, h('b', {}, title), ...body));
  const p = (...parts) => h('p', { class: 'note' }, ...parts);
  const kbd = t => h('span', { class: 'hpk' }, t);
  // a small drawing of OBS's Browser source properties, with the fields to fill in highlighted
  const field = (label, value, on) => h('div', { class: 'hpf' + (on ? ' on' : '') }, h('span', {}, label), h('span', { class: 'hpv' }, value));
  const tick = (label, on) => h('div', { class: 'hpt' }, h('span', { class: 'hpbox' + (on ? ' on' : '') }, on ? '✓' : ''), label);
  const obsWin = h('div', { class: 'hpobs', 'aria-label': 'Drawing of OBS Browser source settings' },
    h('div', { class: 'hpbar' }, 'Properties for ‘SetShark overlay’'),
    field('URL', 'Paste your SetShark overlay link', true),
    field('Width', '1080', true), field('Height', '1920', true),
    tick('Use custom frame rate', false), tick('Control audio via OBS', false),
    field('Custom CSS', '(leave as is)', false),
    tick('Shutdown source when not visible', false), tick('Refresh browser when scene becomes active', false),
    h('div', { class: 'hpbtns' }, h('span', {}, 'Cancel'), h('span', { class: 'on' }, 'OK')));
  const faq = (q, ...a) => h('details', { class: 'hpq' }, h('summary', {}, q), h('div', {}, ...a));

  return h('div', { class: 'page hppage' },
    h('div', { class: 'hphead' },
      h('div', {}, h('h2', {}, 'Add the overlay to OBS'), p('One-time setup, about 2 minutes. After that, you turn the overlay on and off from the extension.')),
      h('div', { class: 'hpsoon' }, h('b', {}, 'Coming soon'), 'The live overlay isn’t available yet. You can design it now on the Overlay page. These steps will work once the OBS link shows up in the extension.')),
    h('div', { class: 'hpgrid' },
      h('div', { class: 'card' },
        h('b', {}, 'Before you start'),
        h('ul', { class: 'hplist' },
          h('li', {}, 'New to streaming from OBS? See Whatnot’s guide: ', h('a', { href: 'https://help.whatnot.com/hc/en-us/articles/5497980244749', target: '_blank', rel: 'noopener' }, 'Using OBS with your livestream ↗')),
          h('li', {}, 'Set OBS to vertical: go to ', kbd('Settings'), ' › ', kbd('Video'), ' and set both Base (Canvas) and Output (Scaled) Resolution to ', kbd('1080x1920'), '.'),
          h('li', {}, 'Sign in to the SetShark Studio extension with your Studio account.'))),
      h('div', { class: 'card' },
        h('b', {}, 'Set it up'),
        h('ol', { class: 'hpsteps' },
          step(1, 'Copy your overlay link', p('Open the extension’s Overlay tab and click Copy OBS link. The link is tied to your account, so keep it private.')),
          step(2, 'Add a Browser source', p('In OBS, click ', kbd('+'), ' under Sources and choose ', kbd('Browser'), '. Select Create new, name it “SetShark overlay,” and click OK.')),
          step(3, 'Enter the link and size', p('Paste your link into URL. Set Width to ', kbd('1080'), ' and Height to ', kbd('1920'), '. Leave everything else as is and click OK.'), obsWin),
          step(4, 'Move it above your camera', p('In the Sources list, drag “SetShark overlay” above your camera. If it doesn’t fill the screen, right-click it and choose ', kbd('Transform'), ' › ', kbd('Fit to screen'), '.')),
          step(5, 'Test it', p('Turn on Show overlay in the extension and hold up an item from tonight’s set. The outlines and boxes appear in the same spots as the Overlay page preview.')))),
      h('div', { class: 'card hpfaq' },
        h('b', {}, 'Common questions'),
        faq('Will the overlay block my camera?', p('No. Browser sources in OBS have a transparent background, so only the outlines and info boxes appear. Don’t add a background color in Custom CSS.')),
        faq('Why are the boxes in the wrong place?', p('Make sure the source is exactly 1080 × 1920 and fills the canvas (Transform › Fit to screen). To move or resize boxes, use Studio’s Overlay page. Dragging the source in OBS moves every box at once.')),
        faq('Why don’t I see anything?', p('Check that Show overlay is on in the extension, the source’s eye icon is on in OBS, and the source is above your camera. If it’s still blank, double-click the source and click ', kbd('Refresh cache of current page'), '.')),
        faq('Why are some boxes cut off on my phone?', p('Phones crop the sides of a vertical stream. Keep boxes inside the yellow “Cut off on phones” lines on the Overlay page. The layout presets do this for you.')),
        faq('Do I need a new link for each show?', p('No. Add the source once and leave it in your scene. To use a different design for a show, pick it in the extension.')),
        faq('Can one set use a different design?', p('Yes. Create a template on the Overlay page and assign it to that set. The extension uses it whenever it’s tracking that set, unless you’ve picked a design for tonight.')))));
}
