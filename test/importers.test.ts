import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { importCsv, importFile, ImportError, parseCsv } from '../src/core/importers.js';

const enc = new TextEncoder();

function zip(files: Record<string, string>): Uint8Array {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name);
    const data = deflateRawSync(Buffer.from(content));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(Buffer.byteLength(content), 22);
    local.writeUInt16LE(nameBuf.length, 26);
    parts.push(local, nameBuf, data);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(data.length, 20);
    c.writeUInt32LE(Buffer.byteLength(content), 24);
    c.writeUInt16LE(nameBuf.length, 28);
    c.writeUInt32LE(offset, 42);
    central.push(c, nameBuf);
    offset += 30 + nameBuf.length + data.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 8);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}

describe('csv parser', () => {
  it('handles quotes, commas, newlines, BOM and semicolons', () => {
    expect(parseCsv('﻿a,b\n"x, y","line1\nline2"\n')).toEqual([
      ['a', 'b'],
      ['x, y', 'line1\nline2'],
    ]);
    expect(parseCsv('a;b\r\n"q""t";2')).toEqual([
      ['a', 'b'],
      ['q"t', '2'],
    ]);
  });
});

describe('importers', () => {
  it('Bitwarden CSV', async () => {
    const csv = `folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp
Work,1,login,GitHub,my note,"pin: 1234",0,https://github.com,max,s3cret,otpauth://totp/x?secret=ABC
,,note,Wifi,"ssid home",,0,,,,`;
    const r = await importFile('bitwarden_export.csv', enc.encode(csv));
    expect(r.source).toBe('bitwarden');
    expect(r.items).toHaveLength(2);
    expect(r.items[0]).toMatchObject({ type: 'login', name: 'GitHub', folder: 'Work', fields: { url: 'https://github.com', username: 'max', password: 's3cret', totp: 'otpauth://totp/x?secret=ABC' } });
    expect(r.items[0]!.notes).toContain('pin: 1234');
    expect(r.items[1]).toMatchObject({ type: 'note', name: 'Wifi', notes: 'ssid home', folder: null });
  });

  it('Bitwarden JSON (unencrypted), with card, ssh key and encrypted rejection', async () => {
    const json = {
      encrypted: false,
      folders: [{ id: 'f1', name: 'Clients' }],
      items: [
        { type: 1, name: 'Hetzner', folderId: 'f1', notes: null, login: { username: 'admin', password: 'pw', totp: null, uris: [{ uri: 'https://hetzner.com' }, { uri: 'https://robot.hetzner.com' }] }, fields: [{ name: 'customer', value: 'K123' }] },
        { type: 3, name: 'Visa', card: { cardholderName: 'Max', number: '4111111111111111', code: '123', expMonth: '7', expYear: '2029' } },
        { type: 5, name: 'Server key', sshKey: { privateKey: '-----BEGIN KEY-----', publicKey: 'ssh-ed25519 AAA' } },
      ],
    };
    const r = await importFile('export.json', enc.encode(JSON.stringify(json)));
    expect(r.source).toBe('bitwarden');
    expect(r.items[0]).toMatchObject({ type: 'login', name: 'Hetzner', folder: 'Clients', fields: { url: 'https://hetzner.com', username: 'admin', password: 'pw' } });
    expect(r.items[0]!.notes).toContain('robot.hetzner.com');
    expect(r.items[0]!.notes).toContain('customer: K123');
    expect(r.items[1]).toMatchObject({
      type: 'card',
      name: 'Visa',
      fields: { cardholder: 'Max', cardNumber: '4111 1111 1111 1111', cvv: '123', expiry: '07/29' },
    });
    expect(r.items[2]).toMatchObject({ type: 'ssh', fields: { privateKey: '-----BEGIN KEY-----' } });
    await expect(importFile('e.json', enc.encode(JSON.stringify({ encrypted: true, data: 'x' })))).rejects.toMatchObject({ code: 'encrypted_export' });
  });

  it('1Password 1PUX (zip)', async () => {
    const data = {
      accounts: [
        {
          vaults: [
            {
              attrs: { name: 'Private' },
              items: [
                {
                  categoryUuid: '001',
                  overview: { title: 'Google', url: 'https://accounts.google.com' },
                  details: {
                    loginFields: [
                      { designation: 'username', value: 'me@gmail.com' },
                      { designation: 'password', value: 'gpw' },
                    ],
                    notesPlain: 'main account',
                    sections: [{ title: '', fields: [{ title: 'one-time password', value: { totp: 'otpauth://totp/G?secret=XYZ' } }, { title: 'recovery', value: { concealed: 'R-1' } }] }],
                  },
                },
                { categoryUuid: '003', overview: { title: 'Door code' }, details: { notesPlain: '4321' } },
                { state: 'archived', categoryUuid: '001', overview: { title: 'Old' }, details: {} },
              ],
            },
          ],
        },
      ],
    };
    const r = await importFile('1PasswordExport.1pux', zip({ 'export.attributes': '{}', 'export.data': JSON.stringify(data) }));
    expect(r.source).toBe('1password');
    expect(r.items).toHaveLength(2);
    expect(r.skipped).toBe(1);
    expect(r.items[0]).toMatchObject({ type: 'login', name: 'Google', folder: 'Private', fields: { username: 'me@gmail.com', password: 'gpw', totp: 'otpauth://totp/G?secret=XYZ', url: 'https://accounts.google.com' } });
    expect(r.items[0]!.notes).toContain('recovery: R-1');
    expect(r.items[1]).toMatchObject({ type: 'note', name: 'Door code', notes: '4321' });
  });

  it('1Password CSV', () => {
    const r = importCsv(`Title,Url,Username,Password,OTPAuth,Favorite,Archived,Tags,Notes
Slack,https://slack.com,me,pw,,false,false,,team chat`);
    expect(r.source).toBe('1password');
    expect(r.items[0]).toMatchObject({ name: 'Slack', fields: { url: 'https://slack.com', username: 'me', password: 'pw' }, notes: 'team chat' });
  });

  it('LastPass CSV with secure note', () => {
    const r = importCsv(`url,username,password,totp,extra,name,grouping,fav
https://x.com,u,p,,,X,Social\\Main,0
http://sn,,,,secret text,My note,,0`);
    expect(r.source).toBe('lastpass');
    expect(r.items[0]).toMatchObject({ type: 'login', name: 'X', folder: 'Social/Main' });
    expect(r.items[1]).toMatchObject({ type: 'note', name: 'My note', notes: 'secret text' });
  });

  it('Chrome and Firefox CSV', () => {
    const chrome = importCsv(`name,url,username,password,note
facebook.com,https://facebook.com/,me,pw,`);
    expect(chrome.source).toBe('chrome');
    expect(chrome.items[0]).toMatchObject({ name: 'facebook.com', fields: { password: 'pw' } });
    const ff = importCsv(`"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"
"https://www.olx.ua","me","pw",,"https://www.olx.ua","{1}","1","1","1"`);
    expect(ff.source).toBe('firefox');
    expect(ff.items[0]).toMatchObject({ name: 'olx.ua', fields: { url: 'https://www.olx.ua', username: 'me', password: 'pw' } });
  });

  it('Proton Pass CSV and JSON zip', async () => {
    const csv = importCsv(`type,name,url,email,username,password,note,totp,createTime,modifyTime,vault
login,Proton,https://proton.me,me@proton.me,,pw,,,1,1,Personal`);
    expect(csv.source).toBe('proton');
    expect(csv.items[0]).toMatchObject({ name: 'Proton', folder: 'Personal', fields: { username: 'me@proton.me' } });
    const json = { vaults: { v1: { name: 'Work', items: [{ state: 1, data: { type: 'login', metadata: { name: 'Jira', note: '' }, content: { itemEmail: 'a@b.c', itemUsername: 'ab', password: 'pw', urls: ['https://jira.com'], totpUri: '' } } }] } } };
    const r = await importFile('Proton Pass_export.zip', zip({ 'Proton Pass/data.json': JSON.stringify(json) }));
    expect(r.source).toBe('proton');
    expect(r.items[0]).toMatchObject({ name: 'Jira', folder: 'Work', fields: { username: 'ab', password: 'pw' } });
    expect(r.items[0]!.notes).toContain('email: a@b.c');
  });

  it('KeePassXC and Dashlane CSV', () => {
    const kp = importCsv(`"Group","Title","Username","Password","URL","Notes","TOTP","Icon","Last Modified","Created"
"Root/Servers","VPS","root","pw","ssh://1.2.3.4","","","0","",""`);
    expect(kp.source).toBe('keepass');
    expect(kp.items[0]).toMatchObject({ name: 'VPS', folder: 'Root/Servers', fields: { username: 'root' } });
    const dl = importCsv(`username,username2,username3,title,password,note,url,category,otpSecret
me,alt,,Amazon,pw,,https://amazon.com,Shopping,`);
    expect(dl.source).toBe('dashlane');
    expect(dl.items[0]).toMatchObject({ name: 'Amazon', fields: { username: 'me', password: 'pw' } });
    expect(dl.items[0]!.notes).toContain('username2: alt');
  });

  it('generic CSV keeps unknown columns in notes and rejects junk', () => {
    const r = importCsv(`Service;Login;Password;URL;PIN
Bank;me;pw;bank.com;9999`);
    expect(r.source).toBe('csv');
    expect(r.items[0]).toMatchObject({ name: 'bank.com', fields: { username: 'me', password: 'pw', url: 'bank.com' } });
    expect(r.items[0]!.notes).toContain('Service: Bank');
    expect(r.items[0]!.notes).toContain('PIN: 9999');
    expect(() => importCsv('a,b\n1,2')).toThrow(ImportError);
  });
});
