import { idText } from '../logic/schemas.js';

export const validate = (schema) => (req, res, next) => {
  req.body = schema.parse(req.body);
  next();
};

/** For router.param: the 12 in /deliveries/12/photo */
export const checkId = (req, res, next, value) => {
  idText.parse(value);
  next();
};
