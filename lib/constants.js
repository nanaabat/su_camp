/**
 * Shared enums. Education codes match the Vue signup form in
 * https://github.com/nanaabat/su-camp-front-end (src/App.vue).
 */

const GENDERS = ['m', 'male', 'f', 'female'];

const EDUCATIONS = ['bs', 'lp', 'up', 'jhs', 'shs', 'coll', 'none'];

const EDUCATION_LABELS = {
  bs: 'Basic School',
  lp: 'Lower Primary',
  up: 'Upper Primary',
  jhs: 'Junior High School',
  shs: 'Senior High School',
  coll: 'College',
  none: 'none'
};

/** Age gap (years) at which the age score reaches zero. */
const AGE_SPAN = 10;

/** Weights sum to 100. Gender and capacity are hard filters, not weights. */
const SCORE_WEIGHTS = {
  age: 50,
  education: 30,
  hobbies: 20
};

/** Neutral score used when a house has nobody to compare, or the attendee listed no hobbies. */
const NEUTRAL_SCORE = 0.5;

const TOKEN_TTL = '12h';
const TOKEN_TTL_SECONDS = 12 * 60 * 60;

const UPDATABLE_ATTENDEE_FIELDS = ['name', 'age', 'gender', 'education', 'hobbies'];

module.exports = {
  GENDERS,
  EDUCATIONS,
  EDUCATION_LABELS,
  AGE_SPAN,
  SCORE_WEIGHTS,
  NEUTRAL_SCORE,
  TOKEN_TTL,
  TOKEN_TTL_SECONDS,
  UPDATABLE_ATTENDEE_FIELDS
};
