// Les groupes de la demande, l'un après l'autre sur une seule machine d'AppVeyor (GitHub en prend une par groupe) : les mêmes scripts, le même
// jugement. TOUR=erreur : le premier défaut de la demande est posé dans le code, et les essais demandés verts doivent tomber.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { cpus, totalmem } from 'node:os';

const PETITS = '.github/scripts/aurora-petits.mjs';
const DEMANDE = '.github/aurora-demande';
const erreur = process.env.TOUR === 'erreur';

const jouer = (args, options) => {
    const r = spawnSync(process.execPath, args, {
        encoding: 'utf8',
        maxBuffer: 1 << 28,
        ...options,
    });
    if (r.error) throw r.error;
    return r;
};

console.log(
    `MACHINE : ${cpus()[0].model.trim()}, ${cpus().length} cœurs, ${Math.round(totalmem() / 2 ** 30)} Go ; tour ${process.env.TOUR}`
);
const partage = jouer([PETITS, 'repartir']);
if (partage.status !== 0) throw new Error(partage.stderr);
let groupes = JSON.parse(partage.stdout.trim().replace(/^petits=/, ''));

if (erreur) {
    const { petits } = JSON.parse(
        readFileSync(`${DEMANDE}/demande.json`, 'utf8')
    );
    const defaut = `${DEMANDE}/${petits.fausses[0].id}.patch`;
    const pose = spawnSync('git', ['apply', '--ignore-whitespace', defaut], {
        encoding: 'utf8',
    });
    if (pose.status !== 0) throw new Error(`${defaut} : ${pose.stderr}`);
    console.log(`ERREUR MISE EXPRÈS : ${defaut}`);
    groupes = groupes.filter((g) => g.sorte === 'verts');
}

let code = 0;
for (const g of groupes) {
    const debut = Date.now();
    const { status } = jouer([PETITS, 'jouer'], {
        stdio: 'inherit',
        env: { ...process.env, GROUPE: JSON.stringify(g) },
    });
    console.log(
        `GROUPE ${g.nom} : code ${status}, ${Math.round((Date.now() - debut) / 1000)} s`
    );
    code = Math.max(code, status ?? 2);
}
console.log(`TOUR ${process.env.TOUR} : code ${code}`);
process.exit(code);
