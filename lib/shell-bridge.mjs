import { ProfileStore } from './profile-store.mjs'
import { beginBoot, prepareRestart, recordFailure, status } from './safe-boot.mjs'

const store = new ProfileStore({ profile: 'desktop' })
const [action, value] = process.argv.slice(2)
if (action === 'boot') process.stdout.write(beginBoot(store))
else if (action === 'state') process.stdout.write(JSON.stringify(status(store).safeMode))
else if (action === 'restart') prepareRestart(store, JSON.parse(value))
else if (action === 'failed') recordFailure(store,value,process.env.DSH_SAFE_ERROR ?? 'Host exit')
else throw Error('Unknown shell bridge operation')
