<?php

use Illuminate\Support\Facades\Route;

Route::redirect('/', '/game');
Route::view('/game', 'game');