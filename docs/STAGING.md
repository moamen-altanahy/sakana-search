- URL: pending the first deploy
- Vercel project id: `prj_lMruhFMLbaYgB0egkqpfnT70UXC2`
- Production branch: `staging`
- Database: its own Neon project, `sakana-search-staging`

A push to `staging` deploys it. The deployment protection is cleared on this project on
purpose: a staging environment that answers 302 to Vercel Authentication is not something a
stranger can try, which is the point of having one.
