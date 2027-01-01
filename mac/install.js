// Builds "Suds by Amelie.app". Built on the Mac itself, because macOS blocks unsigned apps that were downloaded.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

if (process.platform !== 'darwin') {
  console.error('This only works on a Mac.');
  process.exit(1);
}
const dir = import.meta.dirname;
const app = join(homedir(), 'Applications', 'Suds by Amelie.app');
// JSON and AppleScript escape quotes and backslashes the same way.
const text = JSON.stringify;

const script = `
on sh(task)
	do shell script "/bin/sh " & quoted form of ${text(join(dir, 'app.sh'))} & " " & task
end sh

on openPage()
	try
		sh("start " & quoted form of ${text(process.execPath)})
	on error errorText
		display dialog errorText with title "Suds by Amelie" buttons {"OK"} default button "OK" with icon stop
		quit
	end try
end openPage

on run
	openPage()
end run

on reopen
	openPage()
end reopen

on quit
	set isBusy to true
	try
		sh("busy")
	on error
		set isBusy to false
	end try
	if isBusy then
		set choice to button returned of (display dialog "A video is still publishing. Quitting now will interrupt it." with title "Suds by Amelie" buttons {"Quit anyway", "Keep publishing"} default button "Keep publishing" with icon caution)
		if choice is "Keep publishing" then return
	end if
	try
		sh("stop")
	end try
	continue quit
end quit
`;

const run = (command, ...args) => execFileSync(command, args, { stdio: ['ignore', 'ignore', 'inherit'] });
mkdirSync(join(homedir(), 'Applications'), { recursive: true });
rmSync(app, { recursive: true, force: true });
run('osacompile', '-s', '-o', app, '-e', script);

const resources = join(app, 'Contents', 'Resources');
const plist = join(app, 'Contents', 'Info.plist');
copyFileSync(join(dir, 'icon.icns'), join(resources, 'applet.icns'));
// Newer macOS versions add their own icon here, which would win over ours.
rmSync(join(resources, 'Assets.car'), { force: true });
try {
  execFileSync('plutil', ['-remove', 'CFBundleIconName', plist], { stdio: 'ignore' });
} catch {
  // Older macOS versions do not set it.
}
run('plutil', '-replace', 'CFBundleIdentifier', '-string', 'local.sudsbyamelie.uploads', plist);
// The edits above break the signature that osacompile made.
run('codesign', '--force', '--sign', '-', app);
run('open', '-R', app);
console.log(`Done. Double-click "Suds by Amelie" in the Finder window that opened, or drag it to your Dock.\n${app}`);
