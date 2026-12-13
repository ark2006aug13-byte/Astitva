import { Router, Request, Response } from 'express';
import multer from 'multer';
import { supabase, SUPABASE_URL } from '../lib/supabase';
import { prisma } from '../lib/prisma';
import { requireAuth } from '../middleware/auth.middleware';

const router = Router();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// ============================================================================
// GET /api/v1/supabase/status - Health only; do not query or return user records
// ============================================================================
router.get('/status', async (_req: Request, res: Response): Promise<void> => {
  try {
    const { data: buckets, error: bucketsError } = await supabase.storage.listBuckets();
    const { error: tablesError } = await supabase.from('jobs').select('id', { head: true }).limit(1);

    res.json({
      success: true,
      connected: !bucketsError || bucketsError.message !== 'FetchError',
      supabaseUrl: SUPABASE_URL,
      tableExists: !tablesError,
      buckets: buckets ? buckets.map((bucket) => bucket.name) : [],
    });
  } catch {
    res.status(503).json({ success: false, connected: false, error: 'Supabase health check failed.' });
  }
});

// ============================================================================
// POST /api/v1/supabase/submit - Authenticated profile update only
// Resume files must use the dedicated parser flow. This legacy endpoint never
// stores a file or generates a public URL.
// ============================================================================
router.post(
  '/submit',
  requireAuth,
  upload.single('resume'),
  async (req: Request, res: Response): Promise<void> => {
    try {
      if (req.file) {
        res.status(410).json({
          success: false,
          error: 'This legacy endpoint does not accept resume files. Use the authenticated resume upload flow.',
        });
        return;
      }

      const userId = req.userId;
      if (!userId) {
        res.status(401).json({ success: false, error: 'Authentication required.' });
        return;
      }

      const fullName = typeof req.body.fullName === 'string' ? req.body.fullName.trim().slice(0, 120) : '';
      const phone = typeof req.body.phone === 'string' ? req.body.phone.trim().slice(0, 40) : '';
      const updatedUser = await prisma.user.update({
        where: { id: userId },
        data: {
          ...(fullName ? { fullName } : {}),
          ...(phone ? { phone } : {}),
          lastLoginAt: new Date(),
        },
      });

      res.status(200).json({
        success: true,
        message: 'Your profile was updated.',
        data: {
          id: updatedUser.id,
          fullName: updatedUser.fullName,
          phone: updatedUser.phone,
          resumeUrl: null,
        },
      });
    } catch (error) {
      console.error('[supabase/submit] Error:', error);
      res.status(500).json({ success: false, error: 'Failed to update profile.' });
    }
  }
);

// ============================================================================
// GET /api/v1/supabase/submissions - Return only the authenticated user's data
// ============================================================================
router.get('/submissions', requireAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Authentication required.' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        resumes: {
          where: { isPrimary: true },
          select: { id: true, fileName: true, parsedSkillGraph: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!user) {
      res.status(404).json({ success: false, error: 'User not found.' });
      return;
    }

    const resume = user.resumes[0] || null;
    res.json({
      success: true,
      source: 'local_database',
      submissions: [
        {
          id: user.id,
          full_name: user.fullName || '',
          email: user.email || '',
          phone: user.phone || '',
          target_role: null,
          skills: resume?.parsedSkillGraph || '',
          resume_file_name: resume?.fileName || null,
          resume_url: null,
          created_at: resume?.createdAt || user.createdAt,
        },
      ],
    });
  } catch (error) {
    console.error('[supabase/submissions] Error:', error);
    res.status(500).json({ success: false, error: 'Failed to fetch your profile.' });
  }
});

export default router;
