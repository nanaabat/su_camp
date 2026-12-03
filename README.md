# SU Camp API

Housing API for the SU Camp app. An attendee signs up with name, age, gender, education, and hobbies. The API places them in a gendered house that still has a bed, preferring housemates of a similar age, the same education level, and shared hobbies.

The Vue app that talks to this API lives in [nanaabat/su-camp-front-end](https://github.com/nanaabat/su-camp-front-end). This README is the contract between the two. Responses are JSON. Every response includes `X-API-Version: 1`.

Attendees do not have passwords. Signup adds a person to the roster and returns the house they were given. Only an admin can create houses or edit the roster.

## Assignment rules

Gender and capacity are hard rules. Age, education, and hobbies are a score. The highest score wins.

A house is eligible only when both are true:

1. **Gender.** Every value in the house `gender` array is the same canonical gender as the attendee. `m` and `male` are one gender. `f` and `female` are the other. The Vue house form sends `["f", "female"]` or `["m", "male"]`, with the short code first so `house.gender[0]` is `f` or `m`.
2. **Capacity.** The number of occupants is strictly less than `max_capacity`. A full house is never chosen.

Each eligible house gets a score from 0 to 100:

| Axis | Weight | How it is scored |
| --- | --- | --- |
| Age | 50 | `1 - min(1, abs(attendee age - mean housemate age) / 10)`. A gap of 10 years or more scores 0. |
| Education | 30 | Fraction of housemates with the same education code. |
| Hobbies | 20 | Fraction of the attendee's hobbies that at least one housemate listed. Matching ignores case and surrounding spaces. |

An empty house scores **0.5** on every axis (total **50**). An attendee who listed no hobbies also scores **0.5** on hobbies, so a blank hobby list neither helps nor hurts. A same-age, same-education house therefore beats an empty house, and an empty house beats a house whose occupants are a poor match.

Ties break toward the house with fewer occupants, then the smaller house id, so equal matches spread out and the result does not depend on query order.

The last free bed is claimed with this condition, which is checked inside the database update:

```js
{ $expr: { $lt: [{ $size: '$occupants' }, '$max_capacity'] } }
```

The previous query was `{ $lt: ['$max_capacity', '$occupants'] }`. That compares the capacity number to the occupants array, with the operands reversed and with no `$size`. In MongoDB a number is less than an array, so a full house still matched and could be overfilled. Two signups racing for one bed now leave exactly one occupant.

Signup used to finish its `async.waterfall` with `cb(user)`. The first argument of that callback is the error, so the user document was treated as a failure and `res.json(user)` never ran. Signup now returns `201` with the saved attendee on the success path. If no eligible house has room, the API responds `409` and does not keep the attendee.

Education codes are the ones in the Vue signup form:

| Code | Label in the form |
| --- | --- |
| `bs` | Basic School |
| `lp` | Lower Primary |
| `up` | Upper Primary |
| `jhs` | Junior High School (JHS) |
| `shs` | Senior High School (SHS) |
| `coll` | College |
| `none` | none |

Omitted education is stored as `none`.

The stored `assignment` object is the breakdown for the house they joined: `score` (0–100) and the three axis scores `age`, `education`, and `hobbies` (each 0–1), rounded to two decimals. It is computed against the housemates already in the house, not including the new attendee.

## What the current Vue app calls

Base URL in development is `http://localhost:3000` (`config/dev.env.js` sets `API`). Paths the current frontend already uses:

| UI | Method and path | Auth | Body or query | Fields it reads |
| --- | --- | --- | --- | --- |
| Add Member | `POST /user` | Public | `{ name, age, gender, education, hobbies }` | HTTP success only. `gender` is `m` or `f`. |
| Dashboard | `GET /houses` | Public | | `_id`, `name`, `gender[0]`, `occupants.length`, `max_capacity` |
| New House | `POST /house` | **Admin bearer token** | `{ name, gender, max_capacity }` | `name`, then the whole object is appended to the list, so it also needs `_id`, `gender`, `occupants`, `max_capacity` |
| House page | `GET /house?house_id=` | Public | `house_id` | `name`, `occupants[]._id`, `occupants[].name`, `occupants[].gender[0]`, `occupants[].age` |

`POST /house` did not require a token before. It does now. The modernized frontend needs to log in with `POST /admin/login` and send `Authorization: Bearer <token>` on house create and on any roster edit. House and attendee reads used by the dashboard stay public so the existing screens keep working.

`POST /attendees` is the same signup as `POST /user`. New screens should call `POST /attendees`. Keep `POST /user` working for the Vue app that is already written.

## Run locally

Node 20 or newer.

```bash
cp .env.example .env
# Start MongoDB, then edit MONGODB_URI, JWT_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD.
npm install
npm run dev
```

`npm start` runs the API. `npm run dev` restarts it when files change. The process listens on `PORT` (default `3000`). It refuses to start when `MONGODB_URI` or `JWT_SECRET` is missing, or when `JWT_SECRET` is shorter than 24 characters. On startup, if both `ADMIN_USERNAME` and `ADMIN_PASSWORD` are set, that admin is created or its password is updated. The password is read from the environment and is not written into the repo.

```bash
npm test
SEED_SAMPLE_DATA=true npm run seed
```

## Sample data

`npm run seed` inserts a fictional roster and nothing else. It refuses to run unless `SEED_SAMPLE_DATA=true`.

Every seeded house and attendee has `sample: true`, and every name starts with `[SAMPLE]`. They are not real campers. Running the seed again deletes previous `sample: true` rows first. The seed does not create an admin and does not contain a password. Create the admin with `ADMIN_USERNAME` and `ADMIN_PASSWORD`.

Seeded houses are `[SAMPLE] Miriam Hall` and `[SAMPLE] Deborah Hall` (female, capacity 4), and `[SAMPLE] David Hall` and `[SAMPLE] Jonathan Hall` (male, capacity 4). Seven fictional attendees are then signed up through the same assignment rules as the API.

## API

### Errors

```json
{ "error": "Invalid attendee", "details": ["age must be an integer from 1 to 120"] }
```

`details` is only present on validation failures. Status codes are `400` validation or bad id, `401` missing or bad admin token, `404` unknown attendee or house, `409` no bed or a change that would break capacity or gender, `500` unexpected failure. A `500` body is `{ "error": "Internal server error" }` and does not include the exception.

### Health and root

`GET /health` → `200` `{ "ok": true, "db": "connected" }`. Returns `503` when the database is down. Render and Railway use this path.

`GET /` → `{ "name": "su-camp", "health": "/health", "docs": "..." }`.

### Admin login

`POST /admin/login`

```json
{ "username": "admin", "password": "the-password-from-the-environment" }
```

`200`

```json
{
  "token": "<jwt>",
  "token_type": "Bearer",
  "expires_in": 43200,
  "admin": { "username": "admin" }
}
```

The token lasts 12 hours. Send it as `Authorization: Bearer <token>`. Username match is case-insensitive. A wrong username and a wrong password both return `401` `{ "error": "Invalid username or password" }`.

`GET /admin/me` with the bearer token → `200` `{ "username": "admin" }`.

### Sign up an attendee

`POST /attendees` and `POST /user`. Public.

```json
{
  "name": "Ama Boateng",
  "age": 15,
  "gender": "f",
  "education": "shs",
  "hobbies": ["choir", "reading"]
}
```

`age` may be a number or a numeric string. `gender` is `m`, `male`, `f`, or `female`. `hobbies` is an array of strings, at most 20 entries, each at most 40 characters. Blanks are dropped. Repeated hobbies that differ only by case are stored once, keeping the first spelling.

`201`

```json
{
  "_id": "674f0b5e0b1c0a0012ab34cd",
  "name": "Ama Boateng",
  "age": 15,
  "gender": "f",
  "education": "shs",
  "hobbies": ["choir", "reading"],
  "sample": false,
  "house": {
    "_id": "674f0b5e0b1c0a0012ab3401",
    "name": "Miriam",
    "gender": ["f", "female"],
    "max_capacity": 8,
    "sample": false
  },
  "assignment": {
    "score": 50,
    "age": 0.5,
    "education": 0.5,
    "hobbies": 0.5
  }
}
```

The nested house does not include `occupants`. `409` when every house of that gender is full, or none exists. The attendee is not stored in that case.

### Read an attendee

`GET /user?user_id=<id>` and `GET /attendees/<id>`. Public. Same JSON shape as signup. `400` for a bad id, `404` when the id is well formed but missing.

Knowing the id reveals that roster row. Ids are MongoDB ObjectIds. There is no attendee login.

### Admin roster

All of these require the bearer token.

`GET /attendees` → array of attendee objects, sorted by name. Each `house` is the summary object, or `null`.

`PATCH /attendees/<id>` with any of `name`, `age`, `gender`, `education`, `hobbies`. `200` returns the updated attendee. A gender change runs assignment again and removes them from the previous house. If the new gender has no bed, the API returns `409` and leaves the previous name, age, gender, education, hobbies, and house in place.

`POST /attendees/<id>/reassign` runs assignment again for the current profile. `200` returns the attendee. They stay in a gendered house either way: if nothing else is open they return to the previous house when it still has room.

`DELETE /attendees/<id>` → `204` and the bed is freed.

`PATCH /users` is the older editor shape. It requires the bearer token and answers `204` with an empty body.

```json
{ "_id": "<attendee id>", "target": "name", "content": "Ama B." }
```

`target` must be one of `name`, `age`, `gender`, `education`, `hobbies`. Anything else, including `house`, `sample`, or a dotted path, is `400`. The previous handler copied `target` straight into `$set`.

### Houses

`GET /houses` → array sorted by name. Public.

```json
[
  {
    "_id": "674f0b5e0b1c0a0012ab3401",
    "name": "Miriam",
    "gender": ["f", "female"],
    "max_capacity": 8,
    "sample": false,
    "occupants": [
      {
        "_id": "674f0b5e0b1c0a0012ab34cd",
        "name": "Ama Boateng",
        "age": 15,
        "gender": "f",
        "education": "shs",
        "hobbies": ["choir"],
        "sample": false
      }
    ]
  }
]
```

`GET /house?house_id=<id>` → one house in that shape. Public. This is the query the house page uses, not a path parameter.

`POST /house` requires the bearer token. `201` returns the house with `occupants: []`.

```json
{ "name": "Miriam", "gender": ["f", "female"], "max_capacity": 8 }
```

`gender` may also be a single string (`"f"` or `"female"`). Mixed genders are rejected. `max_capacity` is an integer from 1 to 500. The client cannot set `occupants` or `sample` through this route.

`PATCH /house/<id>` requires the bearer token. Body may include `name`, `gender`, and `max_capacity`. `200` returns the house with occupants. `max_capacity` cannot drop below the current occupant count (`409`). `gender` cannot change while anyone lives there (`409`).

`DELETE /house/<id>` requires the bearer token. `204` when the house is empty. `409` when it still has occupants.

## Configuration

| Variable | Required | Purpose |
| --- | --- | --- |
| `MONGODB_URI` | Yes | MongoDB connection string. Local or Atlas. |
| `JWT_SECRET` | Yes | HMAC secret for admin tokens. At least 24 characters. |
| `ADMIN_USERNAME` | For login | Admin name created or updated on startup. |
| `ADMIN_PASSWORD` | For login | At least 8 characters. Not stored in the repo. |
| `PORT` | No | Default `3000`. Render and Railway set this. |
| `CORS_ORIGIN` | No | Comma-separated browser origins. Unset or `*` allows all origins. |
| `SEED_SAMPLE_DATA` | No | Must be `true` to run the sample seed. Leave `false` in production. |
| `NODE_ENV` | No | `production` on the host. `test` during `npm test`. |

## Tests

`npm test` starts an in-memory MongoDB, then runs the ranking tests and the HTTP tests. Nothing is mocked over the assignment query: the suite inserts houses and attendees and checks the house that signup actually persisted. It also asserts that the old capacity predicate matches a full house and the corrected predicate does not.

## Docker

```bash
docker build -t su-camp .
docker run --rm -p 3000:3000 --env-file .env su-camp
```

The image runs as the `node` user and serves `GET /health`. Dependencies are installed from the lockfile with `npm ci --omit=dev`.

## Deploy

The API does not ship with a database or an admin password. The owner creates those accounts and pastes the values into the host. Nothing below can be finished from this repo alone.

### MongoDB Atlas

1. Create an Atlas project and a cluster.
2. Create a database user whose only role is read and write on the `su-camp` database. Use a password that is not used anywhere else.
3. Network access: Render and Railway do not offer a stable outbound IP on their small web services. Either allow the host's current egress range, or temporarily allow `0.0.0.0/0` and rely on the database user's password plus TLS. Prefer a restricted range if the host documents one.
4. Copy the SRV connection string. Put the database user and password in the URI, and set the database name (`...mongodb.net/su-camp?retryWrites=true&w=majority`). This string is `MONGODB_URI`. Do not commit it.

### Render

`render.yaml` is a Blueprint. In the Render dashboard, create a Blueprint, point it at this GitHub repo, and apply the file.

Render will generate `JWT_SECRET`. It will ask for the values marked sync-false:

- `MONGODB_URI` from Atlas
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD` (8 characters or more)
- `CORS_ORIGIN`, the deployed frontend origin, for example `https://su-camp-front-end.example.com`. Use `http://localhost:8080` only for local development. Several origins are comma-separated.

`SEED_SAMPLE_DATA` is set to `false` in the Blueprint. After the service is healthy, sample rows are optional and are loaded from a machine that has the Atlas URI, not by the web process:

```bash
SEED_SAMPLE_DATA=true MONGODB_URI="mongodb+srv://..." npm run seed
```

The service URL is the API base the frontend should call.

### Railway

`railway.toml` builds the Dockerfile and checks `/health`. Create a Railway project from this repo, then set the same variables in the service settings: `MONGODB_URI`, `JWT_SECRET` (a long random string), `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `CORS_ORIGIN`, and `SEED_SAMPLE_DATA=false`. Railway sets `PORT`. Deploy and use the generated service URL as the frontend API base.

Do not run the sample seed as the service start command.

## Secrets

Current tree: no `.env`, no Atlas URI, no admin password, and no private key. `.env` is gitignored. `.env.example` contains placeholders only. The sample seed has no credentials.

Git history was searched across every commit for connection strings (`mongodb://`, `mongodb+srv://`), private keys, AWS-style access keys, and assignments to `password`, `secret`, and `api_key`, excluding `package-lock.json`. No matches. No `.env` file was ever committed. There is nothing in history to rotate or purge.

The commits are authored as `nanaaprewa <turks22n@mtholyoke.edu>`. That is the git author address already published on the repository, not an application secret.
