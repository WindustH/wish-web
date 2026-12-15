import assert from 'node:assert/strict';
import test from 'node:test';
import { captureCodes } from '@wish-web/src/ui/tabShortcutCapture.ts';
import { browserShortcut, defaultShortcuts, keyBinding, navigationAction, readShortcuts, sameBinding, shortcutLabel, validBinding } from '@wish-web/src/core/shortcuts.ts';

test('keybindings preserve Control and Meta independently while normalizing character case', () => {
  const base = {key:'F',ctrlKey:false,metaKey:false,shiftKey:true,altKey:false};
  const ctrl = keyBinding({...base,ctrlKey:true});
  const meta = keyBinding({...base,metaKey:true});
  const both = keyBinding({...base,ctrlKey:true,metaKey:true});
  assert.ok(sameBinding(meta, {key:'f',meta:true,shift:true}));
  assert.ok(sameBinding(ctrl, {key:'f',ctrl:true,shift:true}));
  assert.ok(!sameBinding(ctrl, meta));
  assert.ok(!sameBinding(both, ctrl));
  assert.ok(!sameBinding(both, meta));
  assert.equal(shortcutLabel(ctrl), 'Ctrl + Shift + F');
  assert.equal(shortcutLabel(meta), '⌘ + Shift + F');
  assert.equal(shortcutLabel(both), 'Ctrl + ⌘ + Shift + F');
  assert.ok(!sameBinding({key:'Tab'}, {key:'Tab',shift:true}));
  assert.ok(!sameBinding({key:'k',ctrl:true}, {key:'k',alt:true}));
  assert.ok(validBinding({key:'Tab',shift:true}));
  assert.ok(validBinding({key:'F9'}));
  assert.ok(validBinding({key:'q'}), 'single keys can be bound flexibly');
  assert.ok(!validBinding({key:' '}), 'bare Space still requires a modifier');
  assert.equal(shortcutLabel({key:'h'}), 'h');
  assert.equal(shortcutLabel({key:'j',shift:true}), 'J');
  assert.ok(!validBinding({key:'k',ctrl:'yes'}));
  assert.ok(!validBinding({key:'k',meta:'yes'}));
  assert.ok(!validBinding({key:'k',mod:true}), 'legacy modifiers are accepted only by the migration reader');
});

test('stored preferences preserve disabled commands, fill missing defaults and reject malformed or duplicate keys', () => {
  const defaults = defaultShortcuts();
  assert.deepEqual(readShortcuts(null), defaults);
  const saved = readShortcuts({bindings:{toggleRightSidebar:null,openSettings:{key:'k',mod:true},newSession:{key:' '}},blockedBrowser:{find:false,print:'false'}});
  assert.equal(saved.bindings.toggleRightSidebar,null);
  assert.deepEqual(saved.bindings.openSettings,{key:'k',ctrl:true},'the released key can be used by another action');
  assert.deepEqual(saved.bindings.newSession,defaults.bindings.newSession);
  assert.deepEqual(saved.blockedBrowser,{find:false,print:true,save:true,devTools:true,caretBrowsing:true,closeTab:true,newTab:true,reopenTab:true,privateWindow:true});
  saved.bindings.interruptReply!.key = 'x';
  assert.equal(defaultShortcuts().bindings.interruptReply!.key,'p','preferences cannot mutate shared defaults');
});

test('find navigation shares its switch while F7 caret browsing has an independent preference', () => {
  const event = {key:'F3',code:'F3',ctrlKey:false,metaKey:false,shiftKey:false,altKey:false};
  for (const shiftKey of [false,true]) {
    assert.equal(browserShortcut({...event,shiftKey}),'find');
    assert.equal(browserShortcut({...event,key:'g',code:'KeyG',shiftKey,ctrlKey:true}),'find');
    assert.equal(browserShortcut({...event,key:'g',code:'KeyG',shiftKey,metaKey:true}),'find');
  }
  assert.equal(browserShortcut({...event,key:'F7',code:'F7'}),'caretBrowsing');
  assert.equal(browserShortcut({...event,key:'Process',code:'F7'}),'caretBrowsing');
  assert.equal(browserShortcut({...event,key:'Unidentified'}),'find');
  for (const modifiers of [{altKey:true},{ctrlKey:true},{metaKey:true}]) {
    assert.equal(browserShortcut({...event,...modifiers}),undefined);
    assert.equal(browserShortcut({...event,key:'F7',code:'F7',...modifiers}),undefined);
  }
  assert.equal(browserShortcut({...event,key:'F7',code:'F7',shiftKey:true}),undefined);
  const saved = readShortcuts({blockedBrowser:{caretBrowsing:false}});
  assert.equal(saved.blockedBrowser.caretBrowsing,false);
  assert.equal(saved.blockedBrowser.find,true,'caret browsing does not change find');
});

test('browser commands include developer tools and recognize physical keys reported by an IME', () => {
  const event = {key:'F12',code:'F12',ctrlKey:false,metaKey:false,shiftKey:false,altKey:false};
  assert.equal(browserShortcut(event),'devTools');
  for (const key of ['i','j','c']) {
    assert.equal(browserShortcut({...event,key,ctrlKey:true,shiftKey:true}),'devTools');
    assert.equal(browserShortcut({...event,key,metaKey:true,altKey:true}),'devTools');
    assert.equal(browserShortcut({...event,key,ctrlKey:true,altKey:true}),undefined,'AltGr combinations are not developer shortcuts');
  }
  assert.equal(browserShortcut({...event,key:'Process',code:'KeyF',ctrlKey:true}),'find');
  assert.equal(browserShortcut({...event,key:'Unidentified',code:'KeyP',ctrlKey:true}),'print');
  assert.equal(browserShortcut({...event,key:'f',ctrlKey:true,shiftKey:true}),undefined,'app search retains its own binding');
  assert.equal(browserShortcut({...event,key:'f'}),undefined,'ordinary typing is unchanged');
  assert.equal(browserShortcut({...event,shiftKey:true}),undefined,'Shift+F12 remains separate');
  assert.equal(readShortcuts({blockedBrowser:{devTools:false}}).blockedBrowser.devTools,false);
});

 test('quick switch sessions defaults to ;, files defaults to apostrophe, and legacy F4 migrates', () => {
  assert.deepEqual(defaultShortcuts().bindings.quickSwitchSessions,{key:';'});
  assert.deepEqual(defaultShortcuts().bindings.quickSwitchFiles,{key:"'"});
  assert.deepEqual(readShortcuts({version:4,bindings:{quickSwitchSessions:{key:'F4'}}}).bindings.quickSwitchSessions,{key:';'});
  assert.deepEqual(readShortcuts({version:5,bindings:{quickSwitchSessions:{key:'F4'}}}).bindings.quickSwitchSessions,{key:'F4'});
  assert.deepEqual(readShortcuts({bindings:{quickSwitchSessions:{key:' ',mod:true}}}).bindings.quickSwitchSessions,{key:' ',ctrl:true});
 });

test('legacy mod migrates to Control while explicit Meta and dual-modifier bindings round-trip', () => {
  const saved = readShortcuts({bindings:{quickSwitchSessions:{key:' ',mod:true},openSettings:{key:'k',meta:true},newSession:{key:'k',ctrl:true,meta:true}}});
  assert.deepEqual(saved.bindings.quickSwitchSessions,{key:' ',ctrl:true});
  assert.equal(saved.bindings.searchSessions,null);
  assert.deepEqual(saved.bindings.openSettings,{key:'k',meta:true});
  assert.deepEqual(saved.bindings.newSession,{key:'k',ctrl:true,meta:true});
  assert.deepEqual(readShortcuts(JSON.parse(JSON.stringify(saved))),saved);
  assert.deepEqual(readShortcuts({bindings:{openSettings:{key:'x',mod:'yes'}}}).bindings.openSettings,defaultShortcuts().bindings.openSettings);
});

test('search is unbound on install, reset and upgrade but explicitly reassigned keys survive reload', () => {
  const old = { searchSessions: { key: 'k', mod: true }, searchChat: { key: 'f', ctrl: true, shift: true } };
  for (const stored of [{ bindings: old }, { version: 1, bindings: old }]) {
    const p = readShortcuts(stored);
    assert.equal(p.bindings.searchSessions, null);
    assert.equal('searchChat' in p.bindings, false);
  }
  const custom = { key: 'l', ctrl: true };
  assert.deepEqual(readShortcuts({ bindings: { searchSessions: custom } }).bindings.searchSessions, custom);
  assert.deepEqual(
    readShortcuts({ ...defaultShortcuts(), bindings: { searchSessions: { key: 'k', ctrl: true } } }).bindings
      .searchSessions,
    { key: 'k', ctrl: true },
  );
});

test('focusRegion defaults to h/l, migrates untouched Ctrl+Shift+H/L, and accepts modifiers on navigation keys', () => {
  const defaults = defaultShortcuts();
  assert.deepEqual(defaults.bindings.focusRegionLeft, { key: 'h' });
  assert.deepEqual(defaults.bindings.focusRegionRight, { key: 'l' });
  const migrated = readShortcuts({
    version: 2,
    bindings: { focusRegionLeft: { key: 'h', ctrl: true, shift: true }, focusRegionRight: { key: 'l', ctrl: true, shift: true } },
  });
  assert.deepEqual(migrated.bindings.focusRegionLeft, { key: 'h' });
  assert.deepEqual(migrated.bindings.focusRegionRight, { key: 'l' });
  const explicit = readShortcuts({
    version: 3,
    bindings: { focusRegionLeft: { key: 'h', ctrl: true, shift: true } },
    navigation: { keys: { down: { key: 'j', ctrl: true } } },
  });
  assert.deepEqual(explicit.bindings.focusRegionLeft, { key: 'h', ctrl: true, shift: true });
  assert.deepEqual(explicit.navigation.keys.down, { key: 'j', ctrl: true });
});

test('c/v are default right-sidebar cycle alternates and migrate from v3 without overriding custom bindings', () => {
  const defaults = defaultShortcuts();
  assert.equal(defaults.version, 6);
  assert.equal(navigationAction(defaults.navigation, { key: 'c' }), 'previousSidebar');
  assert.equal(navigationAction(defaults.navigation, { key: 'v' }), 'nextSidebar');
  const migrated = readShortcuts({ version: 3, navigation: { alternates: [{ action: 'openItem', key: 'Enter' }] } });
  assert.equal(navigationAction(migrated.navigation, { key: 'c' }), 'previousSidebar');
  assert.equal(navigationAction(migrated.navigation, { key: 'v' }), 'nextSidebar');
  const removed = readShortcuts({ version: 4, navigation: { alternates: [{ action: 'openItem', key: 'Enter' }] } });
  assert.equal(navigationAction(removed.navigation, { key: 'c' }), undefined);
  assert.equal(navigationAction(removed.navigation, { key: 'v' }), undefined);
});

test('leaveTerminal defaults to Ctrl+Shift+D and yields to existing user bindings', () => {
  const defaults = defaultShortcuts();
  assert.ok(sameBinding(defaults.bindings.leaveTerminal, { key: 'd', ctrl: true, shift: true }));
  const preserved = readShortcuts({ version: 4, bindings: { newSession: { key: 'd', ctrl: true, shift: true } } });
  assert.ok(sameBinding(preserved.bindings.newSession, { key: 'd', ctrl: true, shift: true }));
  assert.equal(preserved.bindings.leaveTerminal, null);
});


test('reserved tab/window keys have independent switches but share physical keyboard locks', () => {
  const base = {key:'t',code:'KeyT',ctrlKey:true,shiftKey:true,altKey:false,metaKey:false};
  assert.equal(browserShortcut(base),'reopenTab');
  assert.equal(browserShortcut({...base,key:'N',code:'KeyN'}),'privateWindow');
  assert.equal(browserShortcut({...base,key:'n',code:'KeyN',shiftKey:false}),undefined);
  assert.equal(browserShortcut({...base,key:'W',code:'KeyW'}),undefined);
  assert.equal(browserShortcut({...base,shiftKey:false}),'newTab');
  assert.equal(browserShortcut({...base,ctrlKey:false,metaKey:true}),undefined);
  assert.equal(browserShortcut({...base,key:'n',ctrlKey:false,metaKey:true}),undefined);
  assert.equal(browserShortcut({...base,altKey:true}),undefined);
  for(const key of ['Process','Unidentified']) assert.equal(browserShortcut({...base,key}),'reopenTab');
  const older=readShortcuts({version:5,blockedBrowser:{newTab:false}}).blockedBrowser;
  assert.deepEqual([older.reopenTab,older.privateWindow],[true,true]);
  assert.deepEqual(captureCodes(older),['KeyW','KeyT','KeyN']);
  const released=readShortcuts({version:5,blockedBrowser:{...older,reopenTab:false,privateWindow:false}}).blockedBrowser;
  assert.deepEqual([released.reopenTab,released.privateWindow],[false,false]);
  assert.deepEqual(captureCodes(released),['KeyW']);
  assert.deepEqual(captureCodes({...older,newTab:true}),['KeyW','KeyT','KeyN']);
  assert.deepEqual(captureCodes({...released,closeTab:false}),[]);
});


test('Space opens the unified palette by default; explicit bindings and disabled states survive', () => {
  const open = { key: ' ' };
  for (const prefs of [defaultShortcuts(),readShortcuts({version:5,navigation:{keys:{command:':'},alternates:[]}})]) {
    assert.equal(navigationAction(prefs.navigation, open), 'command');
    assert.equal(navigationAction(prefs.navigation, ':'), 'command');
    assert.equal(navigationAction(prefs.navigation, { ...open,shift:true }), undefined);
  }
  for (const command of ['x','']) {
    const prefs=readShortcuts({version:5,navigation:{keys:{command},alternates:[]}});
    assert.equal(prefs.navigation.keys.command,command);
    assert.equal(navigationAction(prefs.navigation, open), undefined);
  }
});

test('Help defaults to F1 without taking an existing shortcut or navigation key', () => {
  const key = {key:'F1'};
  assert.deepEqual(readShortcuts({bindings:{}}).bindings.openHelp,key);
  assert.equal(readShortcuts({bindings:{openHelp:null}}).bindings.openHelp,null);
  assert.equal(readShortcuts({bindings:{newSession:key}}).bindings.openHelp,null);
  const alt = readShortcuts({alternates:[{action:'openSettings',binding:key}]});
  assert.equal(alt.bindings.openHelp,null);
  assert.deepEqual(alt.alternates[0]?.binding,key);
  const nav = readShortcuts({navigation:{keys:{focus:'F1'}}});
  assert.equal(nav.bindings.openHelp,null);
  assert.equal(nav.navigation.keys.focus,'F1');
});
