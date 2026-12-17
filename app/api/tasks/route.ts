import { listTasks } from '../../../lib/tasks';
import { getUserId } from '../../../lib/user';

export const dynamic = 'force-dynamic';

export function GET(req: Request) {
  return Response.json(listTasks(getUserId(req)));
}
