import { CommonModule, NgIf } from '@angular/common';
import { HttpClient, HttpClientModule, HttpHeaders } from '@angular/common/http';
import { Component, ElementRef, inject, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule, HttpClientModule, FormsModule, NgIf],
  templateUrl: './home.html',
  styleUrls: ['./home.css']
})
export class Home {
  private router = inject(Router);
  private http = inject(HttpClient);

  @ViewChild('fileInput') fileInput!: ElementRef<HTMLInputElement>;

  uploadedFiles: Array<{ _id: string; originalName: string; path: string; filename: string }> = [];
  uploadMessage = '';

  selectedFiles: File[] | null = null;

  // Chat state
  selectedDocumentId: string | null = null; // <-- store document _id here
  question = '';
  loadingAnswer = false;

  // Chat history per document _id
  chatHistories: { [documentId: string]: { question: string; answer: string }[] } = {};

  ngOnInit() {
    this.loadUserDocuments();
  }

  get selectedDocumentName(): string | null {
    if (!this.selectedDocumentId || !this.uploadedFiles) return null;
    const doc = this.uploadedFiles.find(d => d._id === this.selectedDocumentId);
    return doc ? doc.originalName : null;
  }
  constructor(private sanitizer: DomSanitizer) {}

  sanitizeHtml(html: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(html);
  }

  triggerFileInput() {
    this.fileInput.nativeElement.click();
  }

  onFileSelected(event: any) {
    this.selectedFiles = Array.from(event.target.files);
    this.uploadMessage = '';
  }

  uploadFiles() {
    if (!this.selectedFiles || this.selectedFiles.length === 0) {
      this.uploadMessage = 'Please select PDF(s) to upload.';
      return;
    }

    const existingFilenames = this.uploadedFiles.map(f => f.filename);
    for (const file of this.selectedFiles) {
      if (existingFilenames.includes(file.name)) {
        this.uploadMessage = `File "${file.name}" already uploaded. Please open its chat.`;
        return;
      }
    }

    const token = localStorage.getItem('token');
    if (!token) {
      this.uploadMessage = 'Please login first';
      this.router.navigateByUrl('/login');
      return;
    }

    const formData = new FormData();
    for (const file of this.selectedFiles) {
      formData.append('files', file, file.name);
    }

    const headers = new HttpHeaders().set('x-auth-token', token);

    this.http.post('http://localhost:4000/api/upload', formData, { headers }).subscribe({
      next: (res: any) => {
        this.uploadMessage = 'PDF(s) uploaded successfully!';
        this.loadUserDocuments();
        this.selectedFiles = null;
        if (this.fileInput) {
          this.fileInput.nativeElement.value = '';
        }
      },
      error: (err) => {
        this.uploadMessage = err?.error?.message || 'Error uploading PDF(s).';
        console.error('Upload error', err);
      }
    });
  }

  loadUserDocuments() {
    const token = localStorage.getItem('token');
    if (!token) return;

    const headers = new HttpHeaders().set('x-auth-token', token);
    this.http.get('http://localhost:4000/api/upload', { headers }).subscribe({
      next: (res: any) => {
        this.uploadedFiles = res.documents || [];
      },
      error: (err) => {
        console.error('Could not load documents', err);
      }
    });
  }

  logout() {
    localStorage.removeItem('token');
    localStorage.removeItem('userId');
    this.router.navigateByUrl('/login');
  }

  // Select document by its _id (ObjectId)
  selectDocument(documentId: string) {
    this.selectedDocumentId = documentId;
    this.question = '';

    const token = localStorage.getItem('token');
    if (!token) {
      this.router.navigateByUrl('/login');
      return;
    }

    this.http.get<{ messages: { question: string; answer: string }[] }>(
      `http://localhost:4000/api/chat/${documentId}/history`,
      { headers: { 'x-auth-token': token } }
    ).subscribe({
      next: (res) => {
        this.chatHistories[documentId] = res.messages || [];
      },
      error: (err) => {
        console.error('Failed to load chat history', err);
        this.chatHistories[documentId] = [];
      }
    });
  }

  sidebarOpen = true;

  toggleSidebar() {
    this.sidebarOpen = !this.sidebarOpen;
  }

  askQuestion() {
    if (!this.question.trim() || !this.selectedDocumentId) {
      return;
    }
    this.loadingAnswer = true;
    const token = localStorage.getItem('token');
    if (!token) {
      alert('Please login first.');
      this.router.navigateByUrl('/login');
      this.loadingAnswer = false;
      return;
    }

    this.http.post('http://localhost:4000/api/chat', {
      documentId: this.selectedDocumentId,
      question: this.question
    }, {
      headers: { 'x-auth-token': token }
    }).subscribe({
      next: (res: any) => {
        if (!this.chatHistories[this.selectedDocumentId!]) {
          this.chatHistories[this.selectedDocumentId!] = [];
        }
        this.chatHistories[this.selectedDocumentId!].push({ question: this.question, answer: res.answer });
        this.question = '';
        this.loadingAnswer = false;
      },
      error: (err) => {
        alert(err?.error?.message || 'Error getting answer');
        this.loadingAnswer = false;
      }
    });
  }
}
