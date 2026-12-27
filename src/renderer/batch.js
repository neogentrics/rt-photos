'use strict';
// Copies of every picture in the folder, one after another, into a folder the person chooses. The main process holds the
// list and the paths; a picture that has to be re-saved is put together here, as Compare does it. Nothing is written over.
(function () {
  const $ = (id) => document.getElementById(id);
  const box = $('batch-box');
  let running = false;
  let stopped = false;

  function choices() {
    const same = $('batch-format').value === 'clean';
    $('batch-size').disabled = same;
    $('batch-quality').disabled = same || $('batch-format').value === 'png';
    $('batch-note').textContent = same
      ? 'Each JPEG, PNG and WebP picture is copied without its camera, date, location and other notes. The picture itself is not re-saved. Other kinds are passed by.'
      : 'Each picture is saved again in the chosen form. The copies carry no camera, date or location notes. An animation is saved as one still picture.';
  }

  function busy(on) {
    running = on;
    $('batch-go').hidden = on;
    $('batch-stop').hidden = !on;
    $('batch-close').hidden = on;
    for (const id of ['batch-format', 'batch-size', 'batch-quality']) $(id).disabled = on;
    if (!on) choices();
  }

  async function one(i, kind, platform, longest, quality) {
    if (kind === 'clean') return window.photos.batchClean(i);
    const p = await window.photos.batchRead(i);
    if (!p || p.problem) return { error: p?.problem || 'This picture can’t be opened.' };
    let made = null;
    try {
      made = await window.Decode.open(p, { platform, stale: () => stopped });
      window.photos.besideShown();
      const bytes = await window.Output.encode({ element: made.element, width: made.width, height: made.height, turn: 0 }, kind, { longest, quality });
      return await window.photos.batchSave(i, kind, bytes);
    } catch (err) {
      window.photos.besideShown();
      return { error: err.message };
    } finally {
      if (made) window.Decode.release(made);
    }
  }

  async function run(platform) {
    const job = await window.photos.batchStart();
    if (!job.count) return;
    stopped = false;
    busy(true);
    const kind = $('batch-format').value;
    const longest = Number($('batch-size').value);
    const quality = Number($('batch-quality').value);
    let saved = 0;
    let passed = 0;
    const failed = [];
    for (let i = 0; i < job.count && !stopped; i += 1) {
      $('batch-result').textContent = `${i + 1} of ${job.count}…`;
      const done = await one(i, kind, platform, longest, quality);
      if (done.saved) saved += 1;
      else if (done.passed) passed += 1;
      else failed.push(job.names[i]);
    }
    await window.photos.batchEnd();
    busy(false);
    const parts = [`${stopped ? 'Stopped. ' : ''}${saved} ${saved === 1 ? 'copy' : 'copies'} saved in ${job.folder}.`];
    if (passed) parts.push(`${passed} passed by: not a JPEG, PNG or WebP.`);
    if (failed.length) parts.push(`Not done: ${failed.slice(0, 5).join(', ')}${failed.length > 5 ? ` and ${failed.length - 5} more` : ''}.`);
    $('batch-result').textContent = parts.join(' ');
  }

  let platform = 'linux';
  $('batch-format').addEventListener('change', choices);
  $('batch-go').addEventListener('click', () => { run(platform).catch(() => { busy(false); $('batch-result').textContent = 'The copies couldn’t be made.'; }); });
  $('batch-stop').addEventListener('click', () => { stopped = true; });
  $('batch-close').addEventListener('click', () => box.close());
  // Esc stops the work first, so that nothing goes on unseen.
  box.addEventListener('cancel', (event) => { if (running) { event.preventDefault(); stopped = true; } });

  window.Batch = {
    open(system) {
      platform = system;
      $('batch-result').textContent = '';
      busy(false);
      if (!box.open) box.showModal();
    },
    isOpen: () => box.open,
  };
}());
