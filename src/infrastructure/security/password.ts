import bcrypt from 'bcryptjs';
import { env } from '../../config/env';

/** Hash de senha com bcrypt (salt aleatório embutido). A senha em texto puro nunca é persistida. */
export const hashSenha = (senha: string): Promise<string> => bcrypt.hash(senha, env.BCRYPT_ROUNDS);

export const compararSenha = (senha: string, hash: string): Promise<boolean> => bcrypt.compare(senha, hash);

let hashFicticio: string | undefined;
/**
 * Hash usado quando o e-mail não existe no login: fazemos a comparação mesmo assim,
 * para que o tempo de resposta seja parecido com o de um e-mail existente
 * (mitiga enumeração de usuários por diferença de tempo).
 */
export const obterHashFicticio = (): string => (hashFicticio ??= bcrypt.hashSync('senha-ficticia-anti-enumeracao', env.BCRYPT_ROUNDS));
