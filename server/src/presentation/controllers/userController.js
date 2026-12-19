import { schemas } from '../validation.js';

export const createUserController = ({ userService }) => ({
  list: async (req, res) => res.json(await userService.list(req.user)),
  create: async (req, res) => res.status(201).json(await userService.create(schemas.createUser.parse(req.body))),
  update: async (req, res) => res.json(
    await userService.update(req.user, schemas.id.parse(req.params.id), schemas.updateUser.parse(req.body))),
  remove: async (req, res) => {
    await userService.remove(req.user, schemas.id.parse(req.params.id));
    res.status(204).end();
  },
});
