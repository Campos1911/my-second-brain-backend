import { Test, TestingModule } from '@nestjs/testing';
import { HttpStatus, INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PassportModule } from '@nestjs/passport';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { ConfigModule } from '@nestjs/config';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';

describe('UsersController - Autenticação JWT (Integração)', () => {
  let app: INestApplication;
  let jwtService: JwtService;
  let accessToken: string;

  const mockUsersService = {
    create: jest.fn().mockResolvedValue({
      id: 'new-user-uuid',
      name: 'Novo Usuário',
      email: 'novo.usuario@email.com',
      createdAt: new Date(),
    }),
    findAll: jest.fn().mockResolvedValue({
      data: [],
      meta: { total: 0, page: 1, lastPage: 1 },
    }),
    findOne: jest.fn().mockResolvedValue({
      id: 'user-uuid',
      name: 'Usuário',
      email: 'user@email.com',
    }),
    update: jest.fn().mockResolvedValue({
      id: 'user-uuid',
      name: 'Atualizado',
      email: 'user@email.com',
    }),
    remove: jest.fn().mockResolvedValue({ message: 'Usuário removido com sucesso.' }),
  };

  beforeAll(async () => {
    process.env.JWT_SECRET = 'test_jwt_secret';

    const moduleRef: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PassportModule.register({ defaultStrategy: 'jwt' }),
        JwtModule.register({
          secret: 'test_jwt_secret',
          signOptions: { expiresIn: '1h' },
        }),
      ],
      controllers: [UsersController],
      providers: [
        JwtStrategy,
        {
          provide: UsersService,
          useValue: mockUsersService,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    jwtService = moduleRef.get(JwtService);
    accessToken = jwtService.sign({
      sub: 'user-uuid',
      email: 'user@email.com',
      name: 'Usuário',
    });
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /users (registro público)', () => {
    it('deve permitir criação de usuário sem token (201)', async () => {
      const response = await request(app.getHttpServer())
        .post('/users')
        .send({
          name: 'Novo Usuário',
          email: 'novo.usuario@email.com',
          password: 'senhaForte123',
        });

      expect(response.status).toBe(HttpStatus.CREATED);
      expect(mockUsersService.create).toHaveBeenCalled();
    });
  });

  describe('GET /users', () => {
    it('deve retornar 401 sem token', async () => {
      const response = await request(app.getHttpServer()).get('/users');

      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
      expect(mockUsersService.findAll).not.toHaveBeenCalled();
    });

    it('deve retornar 200 com token válido', async () => {
      const response = await request(app.getHttpServer())
        .get('/users')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(response.status).toBe(HttpStatus.OK);
      expect(mockUsersService.findAll).toHaveBeenCalled();
    });
  });

  describe('GET /users/:id', () => {
    it('deve retornar 401 sem token', async () => {
      const response = await request(app.getHttpServer()).get('/users/user-uuid');

      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
      expect(mockUsersService.findOne).not.toHaveBeenCalled();
    });

    it('deve retornar 200 com token válido', async () => {
      const response = await request(app.getHttpServer())
        .get('/users/user-uuid')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(response.status).toBe(HttpStatus.OK);
      expect(mockUsersService.findOne).toHaveBeenCalledWith('user-uuid');
    });
  });

  describe('PATCH /users/:id', () => {
    it('deve retornar 401 sem token', async () => {
      const response = await request(app.getHttpServer())
        .patch('/users/user-uuid')
        .send({ name: 'Novo Nome' });

      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
      expect(mockUsersService.update).not.toHaveBeenCalled();
    });

    it('deve retornar 200 com token válido', async () => {
      const response = await request(app.getHttpServer())
        .patch('/users/user-uuid')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ name: 'Novo Nome' });

      expect(response.status).toBe(HttpStatus.OK);
      expect(mockUsersService.update).toHaveBeenCalledWith('user-uuid', { name: 'Novo Nome' });
    });
  });

  describe('DELETE /users/:id', () => {
    it('deve retornar 401 sem token', async () => {
      const response = await request(app.getHttpServer()).delete('/users/user-uuid');

      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
      expect(mockUsersService.remove).not.toHaveBeenCalled();
    });

    it('deve retornar 200 com token válido', async () => {
      const response = await request(app.getHttpServer())
        .delete('/users/user-uuid')
        .set('Authorization', `Bearer ${accessToken}`);

      expect(response.status).toBe(HttpStatus.OK);
      expect(mockUsersService.remove).toHaveBeenCalledWith('user-uuid');
    });
  });
});
