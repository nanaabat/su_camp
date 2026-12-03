const { GENDERS, EDUCATIONS } = require('./constants');
const { canonicalGender } = require('./gender');
const { HttpError } = require('./httpError');

function cleanHobbies(input) {
  if (input == null) return { hobbies: [] };
  if (!Array.isArray(input)) return { error: 'hobbies must be an array of strings' };
  const hobbies = [];
  const seen = new Set();
  for (const raw of input) {
    if (typeof raw !== 'string') return { error: 'hobbies must be an array of strings' };
    const hobby = raw.trim();
    if (!hobby) continue;
    if (hobby.length > 40) return { error: 'each hobby must be 40 characters or fewer' };
    const key = hobby.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    hobbies.push(hobby);
  }
  if (hobbies.length > 20) return { error: 'hobbies accepts at most 20 entries' };
  return { hobbies };
}

function parseAge(input) {
  if (typeof input === 'number' && Number.isInteger(input)) return input;
  if (typeof input === 'string' && /^[0-9]+$/.test(input.trim())) return Number(input.trim());
  return null;
}

function validateAttendee(body, { partial = false } = {}) {
  const source = body && typeof body === 'object' ? body : {};
  const errors = [];
  const value = {};
  const keys = partial
    ? ['name', 'age', 'gender', 'education', 'hobbies'].filter((key) => Object.prototype.hasOwnProperty.call(source, key))
    : ['name', 'age', 'gender', 'education', 'hobbies'];

  if (partial && keys.length === 0) {
    throw new HttpError(400, 'Invalid attendee', ['provide at least one of name, age, gender, education, hobbies']);
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'name')) {
    const name = typeof source.name === 'string' ? source.name.trim() : '';
    if (!name || name.length > 80) errors.push('name is required and must be 80 characters or fewer');
    else value.name = name;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'age')) {
    const age = parseAge(source.age);
    if (age == null || age < 1 || age > 120) errors.push('age must be an integer from 1 to 120');
    else value.age = age;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'gender')) {
    const gender = typeof source.gender === 'string' ? source.gender.trim().toLowerCase() : '';
    if (!GENDERS.includes(gender)) errors.push('gender must be m, male, f, or female');
    else value.gender = gender;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'education')) {
    const raw = source.education == null || source.education === ''
      ? 'none'
      : String(source.education).trim().toLowerCase();
    if (!EDUCATIONS.includes(raw)) {
      errors.push('education must be one of bs, lp, up, jhs, shs, coll, none');
    } else {
      value.education = raw;
    }
  } else if (!partial) {
    value.education = 'none';
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'hobbies')) {
    const cleaned = cleanHobbies(partial && !Object.prototype.hasOwnProperty.call(source, 'hobbies') ? [] : source.hobbies);
    if (cleaned.error) errors.push(cleaned.error);
    else value.hobbies = cleaned.hobbies;
  }

  if (errors.length) throw new HttpError(400, 'Invalid attendee', errors);
  return value;
}

function validateHouse(body, { partial = false } = {}) {
  const source = body && typeof body === 'object' ? body : {};
  const errors = [];
  const value = {};

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'name')) {
    const name = typeof source.name === 'string' ? source.name.trim() : '';
    if (!name || name.length > 80) errors.push('name is required and must be 80 characters or fewer');
    else value.name = name;
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'gender')) {
    const raw = source.gender;
    const list = Array.isArray(raw) ? raw : (typeof raw === 'string' ? [raw] : null);
    if (!list || list.length === 0) {
      errors.push('gender must be ["f", "female"] or ["m", "male"]');
    } else {
      const canonical = new Set();
      const gender = [];
      for (const entry of list) {
        const token = typeof entry === 'string' ? entry.trim().toLowerCase() : '';
        const code = canonicalGender(token);
        if (!GENDERS.includes(token) || !code) {
          errors.push('gender must be m, male, f, or female');
          break;
        }
        canonical.add(code);
        gender.push(token);
      }
      if (canonical.size > 1) errors.push('a house holds one gender');
      else if (canonical.size === 1) value.gender = gender;
    }
  } else if (!partial) {
    errors.push('gender must be ["f", "female"] or ["m", "male"]');
  }

  if (!partial || Object.prototype.hasOwnProperty.call(source, 'max_capacity')) {
    const capacity = parseAge(source.max_capacity);
    if (capacity == null || capacity < 1 || capacity > 500) {
      errors.push('max_capacity must be an integer from 1 to 500');
    } else {
      value.max_capacity = capacity;
    }
  }

  if (partial && Object.keys(value).length === 0) {
    errors.push('provide at least one of name, gender, max_capacity');
  }

  if (errors.length) throw new HttpError(400, 'Invalid house', errors);
  return value;
}

module.exports = {
  validateAttendee,
  validateHouse
};
