import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import express from 'express';
import helmet from 'helmet';
import { createDatabase } from './database/connection.js';
import { createUserRepository } from './data/userRepository.js';
import { createTaskRepository } from './data/taskRepository.js';
import { createTaskNoteRepository } from './data/taskNoteRepository.js';
import { createPersonalNoteRepository } from './data/personalNoteRepository.js';
import { createCalendarRepository } from './data/calendarRepository.js';
import { createGoogleCalendarClient } from './data/googleCalendarClient.js';
import { createTokenCipher } from './business/tokenCipher.js';
import { createAuthService } from './business/authService.js';
import { createUserService } from './business/userService.js';
import { createTaskService } from './business/taskService.js';
import { createNoteService } from './business/noteService.js';
import { createCalendarService } from './business/calendarService.js';
import { createEventService } from './business/eventService.js';
import { createSessionCookie } from './presentation/middleware/auth.js';
import { errorHandler } from './presentation/middleware/errorHandler.js';
import { createAuthController } from './presentation/controllers/authController.js';
import { createUserController } from './presentation/controllers/userController.js';
import { createTaskController } from './presentation/controllers/taskController.js';
import { createNoteController } from './presentation/controllers/noteController.js';
import { createCalendarController } from './presentation/controllers/calendarController.js';
import { createRoutes } from './presentation/routes.js';

const clientDist = fileURLToPath(new URL('../../client/dist', import.meta.url));

/** Wires the four layers together. Each layer only knows the one below it. */
export function createApp(config, { fetch } = {}) {
  // 4. Database
  const db = createDatabase(config.db);

  // 3. Data access
  const users = createUserRepository(db);
  const tasks = createTaskRepository(db);
  const taskNotes = createTaskNoteRepository(db);
  const personalNotes = createPersonalNoteRepository(db);
  const calendar = createCalendarRepository(db);
  const google = createGoogleCalendarClient(config.google, fetch);

  // 2. Business
  const userService = createUserService({ users });
  const authService = createAuthService({ db, users, userService, secret: config.secret });
  const calendarService = createCalendarService({
    db, calendar, tasks, google, cipher: createTokenCipher(config.secret),
  });
  const eventService = createEventService({ calendar, users, google, calendarService });
  const taskService = createTaskService({ db, tasks, taskNotes, users, calendarService });
  const noteService = createNoteService({ personalNotes, taskNotes });

  // 1. Presentation
  const app = express();
  app.use(helmet({
    contentSecurityPolicy: {
      // Only force https when the app is served over it.
      directives: { 'upgrade-insecure-requests': config.secureCookies ? [] : null },
    },
    strictTransportSecurity: config.secureCookies,
  }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use('/api', createRoutes({
    authService,
    auth: createAuthController({ authService, cookie: createSessionCookie({ secure: config.secureCookies }) }),
    users: createUserController({ userService }),
    tasks: createTaskController({ taskService }),
    notes: createNoteController({ noteService }),
    calendar: createCalendarController({
      calendarService, eventService, appUrl: config.appUrl, secureCookies: config.secureCookies,
    }),
  }));
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: clientDist }));
  }
  app.use(errorHandler);

  return { app, db, calendarService };
}
