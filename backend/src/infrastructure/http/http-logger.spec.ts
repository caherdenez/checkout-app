import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { httpLoggerOptions } from './http-logger';

describe('HTTP logging configuration', () => {
  it.each([undefined, '', '   '])(
    'uses the right defaults with LOG_LEVEL=%s',
    (level) => {
      expect(httpLoggerOptions('development', level)).toMatchObject({
        level: 'debug',
        transport: { target: 'pino-pretty', options: { colorize: true } },
      });
      expect(httpLoggerOptions('production', level)).toMatchObject({
        level: 'info',
        transport: undefined,
      });
    },
  );

  it('honors a configured level', () => {
    expect(httpLoggerOptions('production', ' error ').level).toBe('error');
  });

  it.each([
    [200, 'info'],
    [404, 'warn'],
    [502, 'error'],
  ])('logs HTTP %i at %s', (status, severity) => {
    const req = new IncomingMessage(new Socket());
    const res = new ServerResponse(req);
    res.statusCode = status;
    const { customLogLevel } = httpLoggerOptions('production', 'error');
    expect(customLogLevel(req, res)).toBe(severity);
    expect(customLogLevel(req, res, new Error('socket error'))).toBe('error');
  });
});
