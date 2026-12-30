import { CircleHelp } from 'lucide-react'
import { Dialog } from './common'
import { tools } from './ArtTools'
import './guide.css'

declare const DOTWAVE_NOTICES: string
declare const DOTWAVE_VERSION: string

const shortcuts = [
  ['Ctrl O', 'Open a project file'],
  ['Ctrl S', 'Save the project on this device'],
  ['Ctrl Shift S', 'Save as a new project'],
  ['Ctrl P', 'Browse saved projects'],
  ['Ctrl Shift E', 'Export a project file'],
  ['Ctrl E', 'Export artwork'],
  ['Ctrl Enter', 'Review before sending'],
  ['Ctrl Z / Ctrl Y', 'Undo / redo'],
  ['Space', 'Play or pause the preview'],
  ['[ / ]', 'Previous / next frame'],
  ['Esc', 'Close a panel or exit full screen'],
  ['?', 'Open this guide'],
]

export function Guide({ close }: { close: () => void }) {
  return (
    <Dialog wide title="Guide & shortcuts" icon={CircleHelp} close={close} className="guide">
      <section>
        <details open>
          <summary>Make a name badge</summary>
          <p>
            Type your name in <b>Text</b> and choose <b>Fit still</b> for a single screen. For longer messages
            choose <b>Scroll left</b> in Playback, or open <b>Motion</b> on a phone. Press Play to check the
            timing.
          </p>
          <p>
            Tap the colored dot to preview a different LED color. Only the brightness control changes the
            physical badge.
          </p>
        </details>
        <details>
          <summary>New Year show</summary>
          <p>
            Open <b>Live → New Year</b>. The show counts down to midnight, shows the time often and plays
            greetings and animations in between. <b>Rehearse midnight</b> jumps to the last seconds, so try it
            before the party.
          </p>
          <p>
            Playing on the badge needs open firmware with live mode. The show then goes on while you use other
            apps. Android shows a notification for it, and Linux keeps it in the system tray. Live frames stay
            in the badge’s memory and never wear its flash.
          </p>
          <p>
            For a stock badge choose <b>Create stored set</b>, send it once and pick the countdown with the
            badge button at 23:59:50.
          </p>
        </details>
        <details>
          <summary>Templates, games and party tools</summary>
          <p>
            <b>Templates</b> fills finished messages with your own words, in English or German.{' '}
            <b>Surprise me</b> puts one together for you.
          </p>
          <p>
            <b>Play</b> has Snake, Pong and Jump, plus dice, a coin, an oracle and a name draw. On a badge
            with live mode the game appears on the LEDs while you hold the controls. <b>Live → Visuals</b>{' '}
            runs fire, stars, falling code and more, and can save a loop as a normal message.
          </p>
        </details>
        <details>
          <summary>Draw, animate and reuse artwork</summary>
          <p>
            Drawing over text creates a separate pixel copy of the first screen. For an entire scrolling
            message, use <b>Animate → Text pages</b> or leave the message as scrolling text.
          </p>
          <p>
            Click a frame to edit it. Duplicate frames to hold a pose. Onion skin shows the previous frame in
            blue. In Draw, drag directly on the LEDs, right-click to erase, or zoom in and pan.
          </p>
          <p>
            Use <b>Clipart → Import</b> for images, GIFs, Badge Magic JSON grids and Dotwave packs. A still
            can be stamped onto a drawing or inserted inline with text. Keep the stamp name between both
            colons when editing.
          </p>
          <p>
            <b>Quick picks</b> learn which designs you use most. Choose <b>Customize</b> to pin up to eight
            designs and set their order. The symbols below the text field follow the same list.
          </p>
        </details>
        <details>
          <summary>Connect and send</summary>
          <p>
            Connect a 44 × 11 Badge Magic unit with a USB data cable or put it in Bluetooth transfer mode.
            Android USB requires a host-capable phone and cable. Enter the four-digit PIN only if the badge
            displays one.
          </p>
          <p>
            <b>Send</b> opens a review. Choose up to eight messages within 8 KiB. Sending replaces every
            stored slot, even if you select only one. The stock protocol has no supported backup command.
          </p>
          <p>
            Check the display after sending. If an animation shifts sideways, switch <b>Frame layout</b> in
            the connection dialog. Try 44 columns for open firmware or 48 for padded frames.
          </p>
        </details>
        <details>
          <summary>Check firmware or install an update</summary>
          <p>
            Open <b>Connect badge → Firmware</b> to check USB details or read the Bluetooth firmware version.
            The <b>Bootloader guide</b> waits for the USB bootloader and checks the recorded board number when
            available. There is no verified way to start it over USB alone on a stock badge. With FOSSASIA
            firmware already running, connect USB and hold KEY2 until one dot lights up.
          </p>
          <p>
            The optional USB installer offers FOSSASIA v0.2 and a newer build with a steadier display, each
            for seven CH582M boards. Check the 44 × 11 display, chip marking, board generation and buttons
            yourself. A stock USB product name cannot confirm compatibility. The wrong image can permanently
            disable the badge.
          </p>
          <p>
            Prepare the selection first, then start the USB bootloader. Dotwave notices it by itself. Choose
            Install and confirm the exact image in the native prompt. Keep the app open and the cable
            connected through verification. To check the running version after restart, use{' '}
            <b>Check version</b>.
          </p>
        </details>
        <details>
          <summary>Read a long text or run a live display</summary>
          <p>
            <b>Long text</b> opens a UTF-8 file or pasted text. In Preview or Live BLE, drag the timeline to
            seek. Stop to bookmark the current position. Stored uploads use whole sections. Test a short
            section and adjust the USB queue delay if needed. Keep <b>Stock safe</b> enabled for unknown
            badges. It limits each stored section to 2,040 columns, the most stock build B can display. For
            animations use <b>Fit for stock</b> to stay within the same limit.
          </p>
          <p>
            Each queued USB upload rewrites the badge and can interrupt playback. Use live Bluetooth streaming
            for frequent updates on compatible FOSSASIA firmware with F055. Long text and live displays
            continue in the background, also with the screen off. A text waits if the badge is out of range.
          </p>
          <p>
            In <b>Live display</b>, try a clock, countdown, score, visuals or playlist. Save a frame for a
            standard badge or broadcast changes to a compatible one.
          </p>
        </details>
        <details>
          <summary>Scan a small code</summary>
          <p>
            Try <b>Micro QR</b> for one to five digits or <b>Rectangular QR</b> for short text. Leave the
            badge still, turn off blink and border, and try a lower brightness if the LEDs blend together.
            Standard QR is available on screen and as a PNG.
          </p>
          <p>
            Use <b>QR codes → Read photo</b> with a straight-on photo. If needed, enable calibration and place
            the four handles around the whole array of LEDs. The preview should show distinct dots. Adjust the
            threshold if Auto misses them.
          </p>
        </details>
        <details>
          <summary>Save and move projects</summary>
          <p>
            The editor always keeps your working draft. Press Ctrl S, or choose Save in the project menu, to
            store it as a project on this device. An orange dot marks unsaved changes. Saving again updates
            the same project and keeps the last ten earlier versions. Work you replace without saving stays
            under Unsaved drafts, and deleted projects stay in the trash for 30 days.
          </p>
          <p>
            My art belongs to this device and is available in every project. Group it in collections, or edit
            a drawing and save it back in place. Back up all writes every project, your art, favorites and
            long text to one file. Restoring merges it with what is already here and never overwrites newer
            work. You can also drop projects, backups, images and text files onto the window.
          </p>
        </details>
        <details>
          <summary>Keyboard shortcuts</summary>
          <p>
            When the pixel canvas has focus, use the arrows to move and Space to toggle an LED. Text fields
            keep their own typing shortcuts.
          </p>
          <dl>
            {shortcuts.map(([key, action]) => (
              <div key={key}>
                <dt>{action}</dt>
                <dd>
                  <kbd>{key}</kbd>
                </dd>
              </div>
            ))}
          </dl>
          <b>Drawing tools</b>
          <dl>
            {tools.map(([, action, , key]) => (
              <div key={key}>
                <dt>{action}</dt>
                <dd>
                  <kbd>{key}</kbd>
                </dd>
              </div>
            ))}
          </dl>
        </details>
        <details>
          <summary>About Dotwave · {DOTWAVE_VERSION}</summary>
          <p>
            An independent offline editor for 44 × 11 Badge Magic displays. Device support follows the
            FOSSASIA uploader and firmware protocols. QR encoding uses bwip-js and the reader uses ZXing-C++
            through WebAssembly.
          </p>
          <pre tabIndex={0}>{DOTWAVE_NOTICES}</pre>
        </details>
      </section>
    </Dialog>
  )
}
