- URL: pending the first deploy
- Vercel project id: `prj_lMruhFMLbaYgB0egkqpfnT70UXC2`
- Production branch: `staging`
- Database: its own Neon project, `sakana-search-staging`

A push to `staging` deploys it. The deployment protection is cleared on this project on
purpose: a staging environment that answers 302 to Vercel Authentication is not something a
stranger can try, which is the point of having one.

## How a deploy is triggered

A push to this branch is what builds the staging deployment. A deploy hook does not work for
these projects: hooks spend the API deployment quota, and a project only builds from git when
deployment creation is enabled for it in its Vercel settings.
