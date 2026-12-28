import assert from 'node:assert/strict';
import { officialAliasMappings, playerMatchScore, leagueMatchScore } from './lib/official-roster-matching';

const checks: Array<{ official: string; local: string; expected: number; label: string }> = [
  { official: 'Djordje Petrovic', local: 'Đorđe Petrović', expected: 0.95, label: 'Serbian diacritics and transliteration' },
  { official: 'Eli Junior Kroupi', local: 'Junior Kroupi', expected: 0.9, label: 'official name with extra given name' },
  { official: 'Loureiro Da Costa, Joao Pedro', local: 'Costinha', expected: 1, label: 'documented player alias' },
  { official: 'Dan Bentley', local: 'Daniel Bentley', expected: 1, label: 'shortened given name' },
  { official: 'Vitalii Mykolenko', local: 'Vitaliy Mykolenko', expected: 1, label: 'transliteration alias' },
  { official: 'Charly Alcaraz', local: 'Carlos Alcaraz', expected: 1, label: 'known player name variant' },
  { official: 'Ibrahim Osman', local: 'Younes Ibrahim', expected: 0, label: 'shared family name must not match' },
  { official: 'Jack Fletcher', local: 'Tyler Fletcher', expected: 0, label: 'distinct academy players must not match' },
  { official: 'Joe Cowan', local: 'Joseph Cowan', expected: 1, label: 'shortened given name' },
  { official: 'Dan Ballard', local: 'Daniel Ballard', expected: 1, label: 'shortened given name' },
  { official: 'Florentino', local: 'Florentino Luís', expected: 1, label: 'single registered name' },
  { official: 'Alisson Becker', local: 'Alisson', expected: 1, label: 'official goalkeeper full name and local short name' },
  { official: 'Jair Cunha', local: 'Jair', expected: 1, label: 'official defender full name and local short name' },
  { official: 'Alisson', local: 'Alisson Becker', expected: 0, label: 'reject reverse goalkeeper alias' },
  { official: 'Jair', local: 'Jair Cunha', expected: 0, label: 'reject reverse defender alias' },
  { official: 'Cowan, Joseph Christopher Leonard', local: 'Joseph Cowan', expected: 0.9, label: 'full registration name with surname and given name' },
  { official: 'Cowan, Joseph Christopher Leonard', local: 'Jack Cowan', expected: 0, label: 'full registration name rejects surname-only match' },
];

for(const [official,local] of [['Minjae Kim','Kim Min-jae'],['Youngwoo Seol','Young-woo Seol'],['Mbala Nzola',"M'bala Nzola"],['Mouhamed Lamine Ndiaye',"Mouhamed Lamine N’Diaye"]]){
  assert.ok(leagueMatchScore(official,local)>=.95);
}
assert.equal(leagueMatchScore('Pedro González López','Pedri','PEDRI'),.95);
assert.equal(leagueMatchScore('Pablo Páez Gavira','Gavi','Gavi'),.95);
assert.equal(leagueMatchScore('Pedro González López','Raúl González','González'),0);
assert.equal(leagueMatchScore('Rodrigo Hernández Cascante','Rodrigo Luna','Rodrigo'),0);
assert.equal(leagueMatchScore('Enzo Kost','Enzo'),0);
assert.equal(leagueMatchScore('',''),0);
let failures = 0;
for (const check of checks) {
  const score = playerMatchScore(check.official, check.local);
  const ok = score === check.expected;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${check.label}: ${check.official} / ${check.local} => ${score}`);
}
if (officialAliasMappings.length < 10) failures++;
console.log(`official roster name checks: ${checks.length}, alias mappings: ${officialAliasMappings.length}, failures: ${failures}`);
if (failures) process.exitCode = 1;
