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
import { createGoogleAuthClient } from './data/googleAuthClient.js';
import { createGoogleCalendarClient } from './data/googleCalendarClient.js';
import { createGmailClient } from './data/gmailClient.js';
import { createGmailRepository } from './data/gmailRepository.js';
import { createChoreRepository } from './data/choreRepository.js';
import { createWhatsappRepository } from './data/whatsappRepository.js';
import { createPushClient } from './data/pushClient.js';
import { createPushRepository } from './data/pushRepository.js';
import { createCrmRepository } from './data/crmRepository.js';
import { createCrmMemberRepository } from './data/crmMemberRepository.js';
import { createAiModels } from './data/aiClient.js';
import { createAiQueue } from './data/aiQueue.js';
import { createTokenCipher } from './business/tokenCipher.js';
import { createAuthService } from './business/authService.js';
import { createUserService } from './business/userService.js';
import { createTaskService } from './business/taskService.js';
import { createPushService } from './business/pushService.js';
import { createNoteService } from './business/noteService.js';
import { createCalendarService } from './business/calendarService.js';
import { createGoogleConnectionService } from './business/googleConnectionService.js';
import { createEventService } from './business/eventService.js';
import { createGmailService } from './business/gmailService.js';
import { createDeclineJudge } from './business/declineDetector.js';
import { createCrmService } from './business/crmService.js';
import { createPortfolioService } from './business/portfolioService.js';
import { createAnalysisService } from './business/analysisService.js';
import { createWhatsappService } from './business/whatsappService.js';
import { createChoresService } from './business/choresService.js';
import { createChoresSummaryService } from './business/choresSummaryService.js';
import { createSessionCookie } from './presentation/middleware/auth.js';
import { errorHandler } from './presentation/middleware/errorHandler.js';
import { createAuthController } from './presentation/controllers/authController.js';
import { createUserController } from './presentation/controllers/userController.js';
import { createTaskController } from './presentation/controllers/taskController.js';
import { createNoteController } from './presentation/controllers/noteController.js';
import { createCalendarController } from './presentation/controllers/calendarController.js';
import { createFollowupController } from './presentation/controllers/followupController.js';
import { createChoresController } from './presentation/controllers/choresController.js';
import { createPortfolioController } from './presentation/controllers/portfolioController.js';
import { createPushController } from './presentation/controllers/pushController.js';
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
  const googleAuth = createGoogleAuthClient(config.google, fetch);
  const google = createGoogleCalendarClient(googleAuth);
  const gmail = createGmailRepository(db);
  const chores = createChoreRepository(db);
  const crm = createCrmRepository(config.crm, fetch);
  const aiQueue = createAiQueue();
  const aiModels = createAiModels(config.ai, fetch, aiQueue);

  // 2. Business
  const cipher = createTokenCipher(config.secret);
  const calendarService = createCalendarService({ db, calendar, tasks, google, cipher });
  const eventService = createEventService({ calendar, users, google, calendarService });
  const pushService = createPushService({ devices: createPushRepository(db), client: createPushClient(fetch) });
  const taskService = createTaskService({ db, tasks, taskNotes, users, calendarService, pushService });
  const crmService = createCrmService({ crm });
  const portfolioService = createPortfolioService({ crm, crmService });
  const gmailService = createGmailService({
    gmail, client: createGmailClient(googleAuth), users, crmService, cipher,
    judgeRefusal: createDeclineJudge(aiModels.find((model) => model.local)), // mail text stays on our own network
  });
  const userService = createUserService({ users, calendarService, gmailService });
  const authService = createAuthService({ db, users, userService, crmMembers: createCrmMemberRepository(db, config.crm), secret: config.secret });
  const googleConnections = createGoogleConnectionService({
    auth: googleAuth, services: { calendar: calendarService, gmail: gmailService },
  });
  const analysisService = createAnalysisService({ crmService, gmailService, aiModels });
  const whatsappService = createWhatsappService({
    whatsapp: createWhatsappRepository(config.whatsapp, fetch),
    crmService,
    ai: aiModels.find((model) => model.local), // private messages stay on our own network
  });
  const choresService = createChoresService({ tasks, users, chores, taskService, crmService, gmailService, whatsappService });
  const choresSummaryService = createChoresSummaryService({ choresService, eventService, whatsappService, aiModels, aiQueue });
  const noteService = createNoteService({ personalNotes, taskNotes });

  // 1. Presentation
  const app = express();
  app.set('trust proxy', 'loopback'); // Tailscale runs on this machine and passes on the visitor's address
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
      googleConnections, eventService, appUrl: config.appUrl, secureCookies: config.secureCookies,
    }),
    followups: createFollowupController({ crmService, gmailService, analysisService }),
    chores: createChoresController({ choresService, choresSummaryService }),
    portfolio: createPortfolioController({ portfolioService }),
    push: createPushController({ pushService }),
  }));
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('/{*path}', (req, res) => res.sendFile('index.html', { root: clientDist }));
  }
  app.use(errorHandler);

  return { app, db, calendarService };
}
